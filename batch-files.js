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

  async function discover(entries, classify, progress = () => {}) {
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
    const result = pair(files);
    return {...result, files, skipped, warnings: warnings.concat(result.warnings)};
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

  root.FPVizFiles = {input, discover, pair, unzip, archive, orderedPipeline};
  if (typeof module !== 'undefined') module.exports = root.FPVizFiles;
})(globalThis);
