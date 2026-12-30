// Local CSV discovery, RWD sidecar pairing and ZIP I/O. No server or CDN.
(function (root) {
  'use strict';
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const table = Uint32Array.from({length: 256}, (_, i) => {
    for (let j = 0; j < 8; j++) i = i & 1 ? (i >>> 1) ^ 0xedb88320 : i >>> 1;
    return i;
  });
  function updateCRC(crc, bytes) {
    for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    return crc;
  }
  const input = name => /\.(csv|zip)$/i.test(name) && !name.startsWith('.');
  const folder = path => path.slice(0, Math.max(0, path.lastIndexOf('/')));
  const leaf = path => path.split('/').pop();
  const view = async blob => new DataView(await blob.arrayBuffer());
  const invalid = 'The ZIP directory is missing or damaged.';

  // A dropped folder can contain thousands of unrelated files and remote
  // filesystem entries. Enumerate a bounded number of directories in
  // parallel, then acquire only supported File handles in bounded groups.
  // Keep the original native traversal order, even when reads finish out of order.
  async function collectEntries(roots, progress=()=>{}, concurrency=8) {
    concurrency=Math.max(1,Math.min(16,Math.floor(concurrency)||8));
    const directories=[], files=[];
    let skipped=0, scanned=0, completedDirs=0;
    const pathOf=entry=>entry.fullPath.replace(/^\//,'');
    function add(entry,order) {
      if(!entry)return;
      if(entry.isDirectory){directories.push({entry,order});return;}
      scanned++;
      const path=pathOf(entry);
      if(!input(entry.name)||(path.includes('/')&&/\.zip$/i.test(entry.name))){skipped++;return;}
      files.push({entry,order,path});
    }
    Array.from(roots).forEach((entry,j)=>add(entry,[j]));
    const report=()=>progress({phase:'scan',directories:completedDirs,scanned,found:files.length,skipped});
    report();
    for(let cursor=0;cursor<directories.length;){
      const group=directories.slice(cursor,cursor+concurrency);cursor+=group.length;
      await Promise.all(group.map(async ({entry,order})=>{
        const reader=entry.createReader();let child=0;
        for(;;){
          const chunk=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject));
          if(!chunk.length)break;
          for(const item of chunk)add(item,[...order,child++]);
          report();
        }
        completedDirs++;report();
      }));
    }
    files.sort((a,b)=>{
      for(let j=0;j<Math.min(a.order.length,b.order.length);j++){
        if(a.order[j]!==b.order[j])return a.order[j]-b.order[j];
      }
      return a.order.length-b.order.length;
    });
    const entries=[];
    progress({phase:'open',done:0,total:files.length});
    for(let j=0;j<files.length;j+=concurrency){
      const group=await Promise.all(files.slice(j,j+concurrency).map(async ({entry,path})=>{
        const file=await new Promise((resolve,reject)=>entry.file(resolve,reject));
        return {file,path};
      }));
      entries.push(...group);
      progress({phase:'open',done:entries.length,total:files.length});
    }
    return {entries,skipped};
  }

  // Read the central directory first. The local header may omit sizes when
  // the archive was streamed. Ignore videos without ever inflating them.
  async function unzip(file) {
    const tail = await view(file.slice(-65557));
    let i = tail.byteLength - 22;
    while (i >= 0 && (tail.getUint32(i, true) !== 0x06054b50 ||
      i + 22 + tail.getUint16(i + 20, true) !== tail.byteLength)) i--;
    if (i < 0) throw Error(invalid);
    const count = tail.getUint16(i + 10, true);
    const size = tail.getUint32(i + 12, true), offset = tail.getUint32(i + 16, true);
    if (tail.getUint32(i + 4, true) || count === 65535 || offset === 0xffffffff || size === 0xffffffff) {
      throw Error('For split or ZIP64 archives, extract the folder and use Browse folder.');
    }
    if (offset + size > file.size || size > 64 * 1024 ** 2) throw Error(invalid);
    const directory = await view(file.slice(offset, offset + size));
    const entries = [], warnings = [];
    let skipped = 0, total = 0, pos = 0;
    for (let n = 0; n < count; n++) {
      const u16 = j => directory.getUint16(pos + j, true);
      const u32 = j => directory.getUint32(pos + j, true);
      if (pos + 46 > size || u32(0) !== 0x02014b50) throw Error(invalid);
      const flags = u16(8), method = u16(10), crc = u32(16), packed = u32(20), length = u32(24);
      const start = u32(42), namesize = u16(28), next = pos + 46 + namesize + u16(30) + u16(32);
      if (next > size) throw Error(invalid);
      const path = decoder.decode(new Uint8Array(directory.buffer, pos + 46, namesize)).replaceAll('\\','/').replace(/^(\.\/)+/, '');
      pos = next;
      if (path.endsWith('/')) continue;
      if (!/\.csv$/i.test(path) || path.split('/').some(part => !part || part.startsWith('.') || part === '__MACOSX') ||
          /^[a-z]:/i.test(path) || path.includes('\0')) {
        skipped++;
        continue;
      }
      if (flags & 1 || ![0, 8].includes(method) || start + 30 + packed > offset) {
        warnings.push(path + ' · Encrypted, damaged or unsupported ZIP entry. Extract it first.');
        continue;
      }
      total += length;
      if (length > 512 * 1024 ** 2 || total > 2 * 1024 ** 3) {
        throw Error('Large ZIP contents. Extract the archive and open the CSVs as a folder.');
      }
      // Bind the offset to this entry, even when two members have the same name.
      entries.push({path, async extract() {
        const header = await view(file.slice(start, start + 30));
        const data = start + 30 + header.getUint16(26, true) + header.getUint16(28, true);
        if (header.getUint32(0, true) !== 0x04034b50 || data + packed > offset) throw Error(invalid);
        let stream = file.slice(data, data + packed).stream();
        if (method === 8) {
          let inflater;
          try { inflater = new DecompressionStream('deflate-raw'); }
          catch { throw Error('This browser cannot expand ZIPs. Extract the folder first.'); }
          stream = stream.pipeThrough(inflater);
        }
        const reader = stream.getReader(), parts = [];
        let bytes = 0, check = -1;
        for (;;) {
          const {done, value} = await reader.read();
          if (done) break;
          bytes += value.length;
          if (bytes > length) { await reader.cancel(); throw Error('Wrong uncompressed size.'); }
          check = updateCRC(check, value);
          parts.push(value);
        }
        if (bytes !== length || (~check >>> 0) !== crc) throw Error('ZIP member failed its integrity check.');
        return new File(parts, leaf(path), {type: 'text/csv'});
      }});
    }
    return {entries, skipped, warnings};
  }

  // One recording per photometry file. Match sidecars only within their own
  // folder, first by matching stem and then by an unambiguous 1:1 layout.
  function stem(file) {
    return file.name.replace(/\.csv$/i, '').toLowerCase().split(/[\s_.-]+/)
      .filter(s => !['events','event','tracking','track','photometry','photo','fluorescence'].includes(s)).join('-');
  }
  function pair(files) {
    const recordings = [], warnings = [], groups = new Map();
    for (const file of files) {
      const key = JSON.stringify([file.archive, folder(file.path)]);
      if (!groups.has(key)) groups.set(key, {photos: [], tracking: [], events: []});
      const group = groups.get(key);
      if (file.type === 'photometry' || file.type === 'processed-photometry') {
        const record = {photo: file, path: file.path, warnings: []};
        group.photos.push(record);
        recordings.push(record);
      } else if (file.type === 'tracking' || file.type === 'events') group[file.type].push(file);
    }
    for (const group of groups.values()) {
      for (const kind of ['tracking','events']) {
        const extras = group[kind], photos = group.photos;
        if (!extras.length) continue;
        if (photos.length === 1 && extras.length === 1 &&
            (!stem(photos[0].photo) || !stem(extras[0]) || stem(photos[0].photo) === stem(extras[0]))) {
          photos[0][kind] = extras[0];
          continue;
        }
        for (const extra of extras) {
          // RWD's canonical Events.csv belongs to the original aligned
          // Fluorescence.csv, even if other exports sit in that folder.
          if (kind === 'events' && /^Events\.csv$/i.test(extra.name) &&
              extras.filter(f => /^Events\.csv$/i.test(f.name)).length === 1) {
            const original = photos.filter(row => /^Fluorescence\.csv$/i.test(row.photo.name));
            if (original.length === 1) { original[0].events = extra; continue; }
          }
          const key = stem(extra);
          const matches = photos.filter(item => stem(item.photo) === key);
          if (key && matches.length === 1 && extras.filter(f => stem(f) === key).length === 1) {
            matches[0][kind] = extra;
          } else {
            warnings.push(extra.path + ' · No unique ' + kind + ' match.');
            for (const row of matches.length ? matches : photos) {
              const message = 'Check ' + kind + ' pairing';
              if (!row.warnings.includes(message)) row.warnings.push(message);
            }
          }
        }
      }
    }
    return {recordings, warnings};
  }

  // Check acquired signal AND reference samples, independent of filenames,
  // clock resets, column order and extra exported/processed columns.
  // Sparse rolling anchors nominate alignments; compare consecutive samples
  // and verify actual numeric values before reporting or suppressing anything.
  const DUP_WINDOW = 16, DUP_STRIDE = 32, DUP_MIN = 128, DUP_BASE = 16777619;
  function diversity(rows, start, end, minimum = 8) {
    const seen = new Set();
    for (let i = start; i < end; i++) {
      if (rows[i]) seen.add(rows[i]);
      if (seen.size >= minimum) return true;
    }
    return false;
  }
  function rolling(rows, visit) {
    if (rows.length < DUP_WINDOW) return;
    let power = 1, hash = 0, missing = 0;
    for (let k = 1; k < DUP_WINDOW; k++) power = Math.imul(power, DUP_BASE);
    for (let i = 0; i < rows.length; i++) {
      if (i >= DUP_WINDOW) {
        const old = rows[i - DUP_WINDOW];
        hash = (hash - Math.imul(power, old)) | 0;
        if (!old) missing--;
      }
      const value = rows[i];
      hash = (Math.imul(hash, DUP_BASE) + value) | 0;
      if (!value) missing++;
      if (i >= DUP_WINDOW - 1 && !missing) visit(hash >>> 0, i - DUP_WINDOW + 1);
    }
  }
  function sameRows(a, b) {
    return a.rows.length === b.rows.length && a.key === b.key &&
      a.rows.every((value, i) => value === b.rows[i]);
  }
  async function duplicateCheck(files, classify, progress) {
    const photos = files.filter(f => f.type === 'photometry' || f.type === 'processed-photometry');
    const prior = [], index = new Map(), matches = [], warnings = [];
    if (photos.length < 2) return {matches, warnings};
    for (let j = 0; j < photos.length; j++) {
      const file = photos[j];
      progress(j, photos.length, 'duplicates');
      try {
        // Read once from disk: use the same bytes to decode the CSV and
        // compute its exact SHA-256 fingerprint. Particularly important for
        // folders stored on external/network/cloud-synced drives.
        let text,digest=null;
        if(root.crypto?.subtle){
          const bytes=await file.file.arrayBuffer();
          text=decoder.decode(bytes);
          try {
            digest=Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',bytes)),
              x=>x.toString(16).padStart(2,'0')).join('');
          } catch { /* numeric matching still works */ }
        } else text=await file.file.text();
        const sig=classify('duplicate_fingerprint',{text});
        const current = {file, sig, digest};
        const candidates = new Map(), checked = new Map(), complete = new Set();
        for (const old of prior) {
          if (digest && digest === old.digest) {
            candidates.set(old, {a:0, b:0, length:sig.rows.length, exact:true});
            complete.add(old);
          } else if (old.sig.count === sig.count && sameRows(old.sig, sig) &&
              diversity(sig.rows, 0, sig.rows.length)) {
            candidates.set(old, {a:0, b:0, length:sig.rows.length});
            complete.add(old);
          }
        }
        // Scan every possible offset in this file, but index only one anchor
        // per 32 rows of previous files. An arbitrary crop can match without
        // having the same start time or sharing a block boundary.
        rolling(sig.rows, (hash, b) => {
          const hits = index.get(hash);
          if (!hits) return;
          for (const {old, a} of hits) {
            if (complete.has(old) || old.sig.count !== sig.count) continue;
            let offsets = checked.get(old);
            if (!offsets) checked.set(old, offsets = new Map());
            const offset = a - b;
            if ((offsets.get(offset) ?? -1) > b || (!offsets.has(offset) && offsets.size >= 64)) continue;
            const other = old.sig.rows;
            let start = b, stop = b + DUP_WINDOW;
            let anchored = true;
            for (let k = b; k < stop; k++) if (sig.rows[k] !== other[k+offset]) { anchored = false; break; }
            if (!anchored) continue;
            while (start > 0 && start+offset > 0 && sig.rows[start-1] && sig.rows[start-1] === other[start+offset-1]) start--;
            while (stop < sig.rows.length && stop+offset < other.length && sig.rows[stop] && sig.rows[stop] === other[stop+offset]) stop++;
            offsets.set(offset, stop);
            const length = stop - start;
            if (length >= DUP_MIN && length > (candidates.get(old)?.length || 0) && diversity(sig.rows, start, stop)) {
              candidates.set(old, {a:start+offset, b:start, length});
            }
          }
        });
        let parsed = null;
        for (const [old, match] of candidates) {
          if (!match.exact) {
            parsed ??= classify('duplicate_fingerprint', {text, values:true}).columns;
            const other = classify('duplicate_fingerprint', {text:await old.file.file.text(), values:true}).columns;
            const {a,b,length} = match;
            if (!parsed.every((column, c) => {
              for (let k = 0; k < length; k++) {
                const x = column[b+k], y = other[c][a+k];
                if (x !== y && !(Number.isNaN(x) && Number.isNaN(y))) return false;
              }
              return true;
            })) continue;
          }
          matches.push({first:old.file, second:file, firstFormat:old.sig.format, secondFormat:sig.format,
            firstLength:old.sig.rows.length, secondLength:sig.rows.length, ...match});
        }
        const anchors = new Map();
        rolling(sig.rows, (hash, a) => {
          if (a % DUP_STRIDE || !diversity(sig.rows, a, a+DUP_WINDOW, 4)) return;
          if (!anchors.has(hash)) anchors.set(hash, []);
          const list = anchors.get(hash);
          if (list.length < 5) list.push(a);
        });
        for (const [hash, positions] of anchors) {
          // Repetitive/flat patterns are not a unique alignment. Bound work
          // for datasets containing many repeated acquisition patterns.
          if (positions.length > 4) continue;
          if (!index.has(hash)) index.set(hash, []);
          const hits = index.get(hash);
          if (hits.length + positions.length <= 128) for (const a of positions) hits.push({old:current, a});
        }
        prior.push(current);
      } catch (error) {
        warnings.push(file.path + ' · Duplicate check unavailable: ' + error.message);
      }
    }
    progress(photos.length, photos.length, 'duplicates');
    return {matches, warnings};
  }

  function resolveDuplicates(files, matches) {
    const omit = new Set(), warnings = [], byFile = new Map();
    const sameFolder = (a,b) => a.archive === b.archive && folder(a.path) === folder(b.path);
    // Only suppress a conventional derived RWD CSV if its readings are
    // verified to be fully contained in a unique original RWD CSV.
    for (const match of matches) {
      const {first, second, firstFormat, secondFormat, firstLength, secondLength, length} = match;
      const raw = firstFormat === 'rwd' && secondFormat === 'derived' ? first :
        secondFormat === 'rwd' && firstFormat === 'derived' ? second : null;
      const derived = raw === first ? second : first;
      if (!raw || !sameFolder(raw,derived) || !/^Fluorescence\.csv$/i.test(raw.name) ||
          !/^Fluorescence_processed\.csv$/i.test(derived.name) ||
          length !== (derived === first ? firstLength : secondLength)) continue;
      const originals = files.filter(f => sameFolder(f,raw) && /^Fluorescence\.csv$/i.test(f.name));
      if (originals.length !== 1) continue;
      omit.add(derived);
      warnings.push(derived.path + ' · Verified derived copy; using Fluorescence.csv with tracking and events instead.');
    }
    for (const match of matches) {
      const {first, second, firstLength, secondLength, length, a, b, exact} = match;
      if (omit.has(first) || omit.has(second)) continue;
      const full = length === firstLength && length === secondLength;
      const label = exact ? 'Exact duplicate CSV' : full ? 'Duplicate fluorescence readings' : 'Partial duplicate fluorescence readings';
      const percentages = [firstLength,secondLength].map(n => (100*length/Math.max(1,n)).toFixed(1)+'%');
      warnings.push(label + ': ' + first.path + ' ↔ ' + second.path +
        ' · ' + length.toLocaleString() + ' shared samples ('+percentages.join(' / ')+
        '); rows '+(a+1)+'–'+(a+length)+' / '+(b+1)+'–'+(b+length)+'. Both retained; review before analysis.');
      for (const [file,i] of [[first,0],[second,1]]) {
        if (!byFile.has(file)) byFile.set(file, []);
        byFile.get(file).push(label + ' · ' + length.toLocaleString() + ' shared samples ('+percentages[i]+
          ' of this recording). See import notes.');
      }
    }
    return {files:files.filter(f => !omit.has(f)), byFile, warnings};
  }

  async function discover(entries, classify, progress = () => {}, {checkDuplicates = true} = {}) {
    const files = [], warnings = [], candidates = [];
    let skipped = 0;
    for (const [archive, entry] of entries.entries()) {
      if (!/\.zip$/i.test(entry.file.name)) {
        candidates.push(entry);
        continue;
      }
      try {
        const zip = await unzip(entry.file);
        skipped += zip.skipped;
        warnings.push(...zip.warnings);
        for (const member of zip.entries) candidates.push({...member, archive, path: entry.path + '/' + member.path});
      } catch (error) { warnings.push(entry.path + ' · ' + error.message); }
    }
    // Limit simultaneous inflation and header reads for large folders.
    for (let i = 0; i < candidates.length; i += 4) {
      const group = await Promise.all(candidates.slice(i, i + 4).map(async entry => {
        try {
          const file = entry.file || await entry.extract();
          const type = classify('classify_csv', {text: await file.slice(0, 65536).text()});
          return {file, path: entry.path, archive: entry.archive, name: file.name, type};
        } catch (error) {
          if (/^(Outputs|Fluorescence-unaligned)\.csv$/i.test(leaf(entry.path)) && /CSV columns do not match/.test(error.message)) skipped++;
          else warnings.push(entry.path + ' · ' + error.message);
          return null;
        }
      }));
      files.push(...group.filter(Boolean));
      progress(Math.min(i + 4, candidates.length), candidates.length);
    }
    // Bundled, curated examples do not need expensive content fingerprinting.
    // User-provided imports retain duplicate checks by default.
    const checked = checkDuplicates ? await duplicateCheck(files, classify, progress) : {matches:[], warnings:[]};
    const resolved = resolveDuplicates(files, checked.matches);
    const result = pair(resolved.files);
    // A verified full duplicate with the same timestamps can also use
    // the canonical sidecar. Do not share events with a cropped, shifted,
    // or unrelated recording, even if it lives in the same folder.
    const byPhoto = new Map(result.recordings.map(row => [row.photo, row]));
    for (const match of checked.matches) {
      if (match.length !== match.firstLength || match.length !== match.secondLength) continue;
      const first = byPhoto.get(match.first), second = byPhoto.get(match.second);
      if (!first || !second || first.photo.archive !== second.photo.archive ||
          folder(first.path) !== folder(second.path)) continue;
      const original = [first, second].find(row => /^Fluorescence\.csv$/i.test(row.photo.name) && row.events);
      const copy = original === first ? second : first;
      if (!original || copy.events) continue;
      try {
        const a = classify('duplicate_fingerprint', {text: await original.photo.file.text(), values: true});
        const b = classify('duplicate_fingerprint', {text: await copy.photo.file.text(), values: true});
        if (a.time.length === b.time.length && a.time.every((t, i) => t === b.time[i])) copy.events = original.events;
      } catch { /* leave ambiguous event pairing to the user */ }
    }
    for (const record of result.recordings) record.warnings.push(...(resolved.byFile.get(record.photo) || []));
    return {...result, files:resolved.files, skipped, warnings: warnings.concat(checked.warnings, resolved.warnings, result.warnings)};
  }

  // Build a single local download. Keep the large file bodies as Blobs so
  // making the final archive does not concatenate the CSVs into one string.
  function archive() {
    const bodies = [], directory = [];
    let offset = 0, directorySize = 0, count = 0;
    const tooBig = 'ZIP limit reached. Export fewer recordings at a time.';
    return {
      async add(path, value) {
        const blob = value instanceof Blob ? value : new Blob([value]);
        const name = encoder.encode(path);
        let crc = -1, compressor;
        try { compressor = new CompressionStream('deflate-raw'); } catch { /* store uncompressed */ }
        let packed = blob;
        if (compressor && typeof TransformStream === 'function') {
          // Checksum the source in the same stream that feeds compression.
          // No second pass over the original CSV or extra full-size buffer.
          const checksummed = blob.stream().pipeThrough(new TransformStream({
            transform(chunk, controller) {
              crc = updateCRC(crc, chunk);
              controller.enqueue(chunk);
            }
          }));
          packed = await new Response(checksummed.pipeThrough(compressor)).blob();
        } else {
          const reader = blob.stream().getReader();
          for (;;) {
            const {done, value} = await reader.read();
            if (done) break;
            crc = updateCRC(crc, value);
          }
          if (compressor) packed = await new Response(blob.stream().pipeThrough(compressor)).blob();
        }
        if (offset + packed.size + 30 + name.length >= 0xffffffff || name.length > 65535 || blob.size >= 0xffffffff || count >= 65534) throw Error(tooBig);
        const local = new DataView(new ArrayBuffer(30)), central = new DataView(new ArrayBuffer(46));
        local.setUint32(0, 0x04034b50, true);
        local.setUint16(4, 20, true);
        local.setUint16(6, 0x800, true);
        local.setUint16(8, compressor ? 8 : 0, true);
        local.setUint16(12, 33, true); // 1980-01-01, earliest valid DOS date
        local.setUint32(14, ~crc, true);
        local.setUint32(18, packed.size, true);
        local.setUint32(22, blob.size, true);
        local.setUint16(26, name.length, true);
        central.setUint32(0, 0x02014b50, true);
        central.setUint16(4, 20, true);
        new Uint8Array(central.buffer).set(new Uint8Array(local.buffer, 4), 6);
        central.setUint32(42, offset, true);
        bodies.push(local, name, packed);
        directory.push(central, name);
        offset += 30 + name.length + packed.size;
        directorySize += 46 + name.length;
        count++;
      },
      finish() {
        if (offset + directorySize + 22 >= 0xffffffff) throw Error(tooBig);
        const end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true);
        end.setUint16(8, count, true);
        end.setUint16(10, count, true);
        end.setUint32(12, directorySize, true);
        end.setUint32(16, offset, true);
        return new Blob([...bodies, ...directory, end], {type: 'application/zip'});
      }
    };
  }

  // Run a small number of independent export jobs concurrently, while
  // consuming results in input order. At most one recording per lane is
  // retained, so a large ZIP never needs all its uncompressed CSVs in RAM.
  async function orderedPipeline(items, lanes, produce, consume) {
    if (!lanes.length) throw Error('At least one export lane is required.');
    const pending = new Map();
    const start = i => {
      if (i >= items.length) return;
      const lane = lanes[i % lanes.length];
      // Attach the rejection handler immediately: a later recording can
      // fail before the current one has finished compressing.
      pending.set(i, Promise.resolve().then(() => produce(items[i], lane, i))
        .then(value => ({value}), error => ({error})));
    };
    for (let i = 0; i < lanes.length; i++) start(i);
    for (let i = 0; i < items.length; i++) {
      const result = await pending.get(i);
      pending.delete(i);
      await consume(items[i], result, i);
      start(i + lanes.length);
    }
  }

  root.FPVizFiles = {input, collectEntries, discover, pair, unzip, archive, orderedPipeline};
  if (typeof module !== 'undefined') module.exports = root.FPVizFiles;
})(globalThis);
