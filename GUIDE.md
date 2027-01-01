# FPViz user guide

[Launch FPViz](https://kravitzlab.github.io/FPViz/) · [Back to README](README.md) · [Technical methods and validation](METHODS.md)

This is the detailed companion to the quick-start README. FPViz also includes searchable, illustrated help: open **Settings → Help** or press **?**.

## Slice Data

Open **Slice Data** after loading (for a batch, open an individual recording). Four clickable QC badges show cumulative stages: **All data → Remove artifacts → Time limits → Around events**. Inspect any stage without changing the applied recording. In Remove artifacts, review suggested low-QC/artifact exclusions or drag on the timeline; in Time limits, enter minutes to remove from each end or drag to retain a continuous range; in Around events, enable event-only selection and choose all inputs or one input, with a default ±1 minute window. Event windows overlap only once, and never restore earlier exclusions. Each badge shows a separately processed QC score and retained fraction, and the graph displays that stage's processed Z-score, local QC (two-minute windows by default) and source event onsets on the original clock. Green = retained, red = removed, amber = suggested. Click Apply slice to use the final cumulative selection for all analysis and tracking. The fit uses retained samples and their actual elapsed times; filters and QC do not cross gaps. Runs shorter than 60 seconds are unscored; partial scoring coverage is shown. Cancel draft, undo or restore all as needed.


## Quick start

Choose **Help** or press **?** for the current tab. Search across topics or select **Quick start** to follow the sample recording. On a phone, tap **Topics** to browse. Press **Esc** or use the close button to return to your recording.

1. Drop a recording folder or choose **Browse folder**. You can also drop individual files or choose **CSV or ZIP**. FPViz recognizes CSVs by their columns. Your browser may ask to confirm a folder upload. The recordings stay on your computer. Use the named columns above or an RWD photometry CSV with `Time` or `TimeStamp`, `CH1-470` and `CH1-410`. Put headers on row 1 or 2. If the file has more channels (`CH2-470`, `CH2-410`, and so on, or `CHn-560`), FPViz asks you to name each one. You can also pick the colors of each channel's traces. The names label the plots and prefix the exported columns, and you can change names and colors later with **Edit names and colors**. Choose **Load sample data** to open all eight examples as a batch, including the original [RWD photometry recording](Sampledata/example/Fluorescence.csv) and seven recordings with tracking and events. Open any recording to explore its individual workflow.
   **Duplicate checks.** FPViz compares photometry content across user-uploaded files in a single import, including across ZIPs and folders. The curated bundled sample recordings skip this check. It flags identical CSVs (where browser SHA-256 is available), identical informative raw signal/reference sequences, and exact contiguous overlaps of at least 128 valid samples, even with different filenames or reset timestamps. The import notes and recording cards identify overlapping files and the longest matching segment; both recordings are kept for review. This does not detect all resampled, re-normalized, rounded or otherwise altered duplicates. Repetitive patterns and missing readings are not reliable overlap evidence. If an RWD folder contains a unique `Fluorescence.csv` and a `Fluorescence_processed.csv` whose acquired readings are verified to be fully contained in the original, FPViz imports only the original, pairs tracking and events normally, and reports the omitted derived copy. Original files are never changed.
2. Drop an optional tracking CSV into the same box, either together with photometry or separately. It needs `TimeStamp` and `Position` (formatted as `X;Y` in pixels). Raw RWD photometry and tracking use milliseconds. Imported Z-scores and event columns are preserved as source columns in processed exports. FPViz identifies and loads the files automatically and shows both previews.
3. In **Slice Data**, review the four cumulative stages. Use **Exclusion details & QC settings** to enter exact artifact intervals. Choose **Apply slice** to use the retained periods for preprocessing. Removed periods keep their original position on the time axis as gaps.
4. Open **Preprocessing** to run the pipeline and see the final Z-scored trace. Use the sidebar to view bleaching or motion correction and adjust the fit window in 300-second steps. The baseline percentile adjusts in 5% steps, and the pipeline updates automatically. **Exponential fit** selects Fast (default) or Legacy (the original solver). Fast initializes the bounded model from 2,048 sample-bin means and refines it on every original sample in the fit window; each signal and reference has its own fit. Short or late-start windows and poorly constrained prefix fits may use Legacy automatically. The audit records the requested method and actual solver for each channel. Choose Legacy to reproduce the previous algorithm exactly. Small numerical differences can affect downstream results; the selected fit is still extrapolated across all retained samples.
5. Revisit **Quality Control** after fitting if needed. Open **Peak Detection** to detect peaks automatically and adjust the prominence slider to update the plots.
6. To label behavioral events, drop the recording's `Events.csv` (columns `TimeStamp`, `Name`, `State`) with the photometry file, or load it in **Event Detection**. Enter how many event types are labeled, then pick each type's input (`Input1`–`Input4`), pulse width in ms, and tolerance. The table of inputs shows the pulse widths found in the file. Leave the width blank to label every pulse on an input. Choose **Apply event types** to draw the events on the traces. Under **Derived events**, choose **Add derived event** and read each row as a sentence, for example *Tone followed by Pellet from 0 to 10 s after, marked at Tone*, or *Lick in bouts with gaps of at most 0.5 s and 3 to any events, marked at bout start*. A rule can use the pulse types and the derived types above it. Open **Measures** on any row to pick what is worked out for each event; clear **Plot** to keep a type off the traces while still using it in rules.
7. Use **Perievent Analysis** to average the signal around an event type (mean ± SEM).
8. Open **Export** to download results. Each export has its own button and becomes available once its step has run: the processed recording, detected peaks, decoded events, and perievent traces as CSV, plus the audit log as JSON.

## Working with multiple recordings

Choose **Browse folder** for a directory tree, or **CSV or ZIP** for a ZIP or multiple files. You can also drop them on **Load data**. With two or more photometry CSVs, FPViz automatically preprocesses each recording and calculates its spectra, channel QC and peaks. Each file has its own time axis and fit. Dense batch traces show the minimum and maximum in each display column. For long recordings, workers first collect those ranges in 4,096 time bins. The preview leaves gaps blank and does not connect alternating highs and lows. Analysis uses the original samples.

- For RWD exports, keep each session's `Fluorescence.csv`, `Track.csv` and `Events.csv` together in its own folder. If several recordings share a folder, use matching names such as `Mouse1.csv`, `Mouse1_track.csv` and `Mouse1_events.csv`. Check import notes for unmatched files. Videos are ignored.
- In **Pre-Processing**, each channel has two scored components, the raw power spectrum, suggested review flags, integrity warnings, its score, and a corrected Z-score trace for the entire retained recording. The QC waveform and its quiet noise are in corrected fluorescence units (AU); the score itself does not depend on baseline Z normalization. The score does respond to the chosen reference correction and filter. Amber shading marks possible artifacts. Open a recording to zoom in or review the suggested exclusions.
- Switch tabs to compare results across recordings. Search by path or sort by the lowest channel QC score or flag count. **Pause** lets the current files finish. Open a completed row for its interactive plots, use the arrows to move between results, or choose **All recordings** to return.
- Adjust the settings for one recording, then use **Apply … to all** to copy the current tab's settings to compatible recordings. Exclusions stay specific to each recording. Event decoding and perievent alignment require event files and your event definitions.
- In batch **Quality Control**, choose **Download Report** to save the current search results in the selected order. Each page holds up to ten channel traces, keeping a recording together. Choose 1m, 5m, 15m (default), 30m or All for a common time axis from the original recording start. Every overview trace has the same −10 to +30 Z axis and a 20 Z ruler; amber edge marks indicate clipped excursions. Click a score box with a Review label and the flag names to jump to its linked review page, including raw power for spectral flags or time-local raw and processed traces for timed flags. Review pages link back to the overview. These flags do not deduct points or remove samples. **Shared Y scale** affects the interactive QC list only. QC metrics cover the full retained recording. Use the CSV for editable values.
- **Summary CSV** has one row per channel. **Download ZIP** includes that summary and a numbered folder for each successful recording, with processed data, peaks, an audit and any decoded events or perievent results. The search box filters the view only. The ZIP lists failed recordings in `skipped.txt`.
- ZIP import supports ordinary stored and deflated CSVs. For encrypted, split or ZIP64 archives, or more than 512 MiB per CSV or 2 GiB of CSVs in one archive, extract the files first and use **Browse folder**. Opening a different batch replaces the current one.

## CSVs with named signal and reference columns

Use `Time` in seconds, `Fluorescence` and `Isosbestic` (also spelled `Isobestic`). Column order and capitalization do not matter. Include `Y_position` and `X_position` for tracking. FPViz displays tracking when at least two rows have both coordinates. Blanks and NaNs stay missing. A separately attached tracking CSV takes priority if it loads successfully. These headers specify no wavelengths or position units.

- **Sampling.** Ordinary measurements keep every row. Some systems update one channel per row while holding the other channel's last reading. For files with only the columns above and at least 64 rows, FPViz checks for opposite, consistent update rows with frequent changes in both channels. When it detects this pattern, it pairs adjacent measurements within each uninterrupted run and uses the fluorescence time. For example, 39.06 rows/s gives roughly 19.53 pairs/s. Position comes from the fluorescence row or, if incomplete, the reference row. Files with extra annotation columns retain every row.
- **Pauses.** The plot starts at zero and keeps gaps in elapsed time. Intervals at least 1.5 times the median row interval break pairing, filtering and peak windows. Use **Slice Data → Time limits** to isolate a period and **Apply slice** to fit and score it separately. By default, one bleaching fit, motion correction and normalization use all retained samples. Compare the separate periods if the baseline shifts after a pause.
- **Exports.** `TimeStamp_Original` holds the fluorescence clock and paired files also include `ReferenceTime_Original`. The audit records the clock origin, source row count, pairing, unmatched rows, gaps and position coverage. The batch summary distinguishes the duration of the retained span from the source recording time excluding gaps.

## Choosing the Y scale

Select **Y Auto** next to a trace title to adjust that plot alone. FPViz remembers the scale for each plot while the recording is loaded. Matching batch and detail plots share the setting. A plot that combines several channels has its own scale.

- **Auto** uses the full extent outside suspected QC artifacts on that channel. It keeps the highest unflagged peak. In windows with at least 200 finite samples, the lower limit also ignores dips more than one middle-99% span below the 0.5th percentile. This display heuristic can hide real dips. A fully flagged window shows the full range.
- **All peaks** keeps the Auto lower limit and shows the highest sample, even inside a flagged interval. Use this if you suspect QC flagged a real transient.
- **Middle 99.9%** uses the 0.05th and 99.95th percentiles of signal amplitude.
- **Middle 99%** uses the 0.5th and 99.5th percentiles.
- **Middle 90%** uses the 5th and 95th percentiles for a closer look at smaller fluctuations.
- **Trim ends** uses the lowest and highest readings after skipping the first and last 5% of samples in time. This keeps large peaks in the middle visible when the extremes are at startup or shutdown.
- **Full range** shows the entire amplitude range. Use it to inspect unusually tall peaks or deep dips. In Peak Detection, triangles at the edges mark peaks outside the current view.

FPViz calculates limits before reducing the number of points for display. It combines the ranges of the traces on a shared axis and adds 6% padding at each end. A time-window preset uses the samples in that window. Percentile modes use the full range for fewer than 20 finite readings or a flat middle. Spectra, score graphics, spatial maps and trial numbers keep their own scales. Changing the display leaves all samples, fits, scores, peak detection and exports unchanged.

## Movement and immobility from tracking

Open **Event Detection → Tracking events** with embedded X/Y positions or a matching tracking CSV. No TTL file is required. Check **Calibrate speed** against a measured distance in the video. The starting values are 17.5 cm per 720 coordinate units, with a zero-phase, second-order 1 Hz Butterworth low-pass filter. For coordinates in cm use 1 and 1. Check the thresholds against video before comparing recordings.

Choose **Apply tracking events**. Detection uses filtered speed in cm/s and elapsed seconds, with separate start and stop thresholds for hysteresis.

- **Movement onset** requires a confirmed low-speed period, then a crossing to at least 3 cm/s. Speed must remain above 1 cm/s for at least 0.5 s. The marker goes at the original crossing.
- **Movement offset** marks the first sample at or below 1 cm/s once speed stays there for at least 0.25 s. Shorter stops within confirmed movement are merged.
- **Immobility** marks the start of a continuous period at or below 1 cm/s lasting at least 2 s, ending at the first higher sample. It can coincide with an offset and can also follow slower activity. Its minimum duration must be at least the minimum stop duration.

All thresholds and durations are editable. Durations for confirmation use the time from the first to the last qualifying sample. The exported bout ends at the first sample of the next state. The preview shows the applied settings, counts, speed coverage and individual bouts. **Plot on traces** controls overlays independently of analysis and export.

Only complete bouts with observed boundaries are labeled. Missing pairs, including `-1;-1`, and timestamp intervals at least 1.5 times the median interval on either clock interrupt tracking. Interpolation is confined to neighboring valid observations. Speed, filtering and detection restart after each interruption or cut. External runs with fewer than three positions and speed runs too short for filter padding are omitted. Edge bouts and trials near gaps may therefore be underrepresented. Reapply tracking events after changing exclusions or replacing tracking.

In **Perievent Analysis**, select any of the three labels. The entire sampled trial window must have uninterrupted speed and retained photometry. In **Export**, the events CSV includes the duration for tracking events, the bouts CSV gives both clocks, the processed CSV includes calibrated speed and markers, and the audit stores calibration, thresholds, durations and coverage. Batch exports include the same files. Copy event settings only across recordings with matching calibration. TTL rules and their measures remain independent.

## Tracking cleanup and calibration

The Load tab shows a tracking preview if position data are available; use its arrow to open Tracking.

Choose **Draw calibration line**, drag a known distance in the full retained trajectory and enter its measured length in cm. Add lines to average independent cm/coordinate-unit ratios, undo the last line, or use **Already cm** for calibrated coordinates. Calibration is saved in original camera coordinates and in the audit.

Preview cleanup before applying it. Isolated-jump removal and short, bracketed gap repair use a fixed 50 cm/s maximum speed and 0.5 s maximum gap. Ambiguous fast transitions and long gaps break speed runs. Draw exclusion boxes to omit camera regions; excluded frames and QC-excluded periods are not interpolated. The original and cleaned trajectories can be viewed independently or alternated automatically, with matching density colors. Speed traces use the 1 Hz second-order filter and the original recording clock, with gaps over excluded intervals. Apply cleanup only when satisfied; **Restore original** reverses it. The tracking CSV documents original and cleaned positions, status and runs. Cleanup is optional, recording-specific and does not alter photometry QC.

Use Play, the timeline slider and window selector (5 s to All) to inspect positions. Click a speed plot to jump to that time. Arrow keys move 10% of the window (at least 1 s); Shift + arrow moves a full window. Exclusion regions apply to the entire recording.

## Working with several channels

FPViz detects each supported optical signal/reference pair and asks for channel names and colors. Channels are fit, normalized and scored independently, with synchronized time navigation. Each has its own mean spontaneous transient and peak summaries. Manual time exclusions apply to every channel in a recording.

## Event rules and measured behavior

Decode RWD TTL pulses from up to four digital inputs, using the pulse width to distinguish event types on the same input. Derived rules can define events from their order and timing, for example a tone followed (or not followed) by a pellet, a press without a preceding press, or a lick bout. Rules can build upon earlier rules. Outcomes depending on time outside the recording are unmatched, not guessed.

Choose **Measures** on event rows to calculate event number, time since a previous event, linked-event latency, events per bout, bout duration or the count and latency of other events in a window. Measures are summarized in the UI and exported per event. In **Perievent Analysis**, average complete trials (mean ± SEM), inspect the heatmap and click a row or enter a trial number for individual trials with other events marked.

## Saving your work

The Export tab provides processed data, peak times, decoded events, trial traces, optional tracking bouts and an audit JSON. Use the audit to retain processing settings and exclusions. Plot toolbars provide PNG export. For a batch, the summary CSV and ZIP contain channel-level metrics and per-recording files. Download exports before refreshing; loaded recordings and results are session-local.

## Optional usage tracking

Like FEDViz, hosted FPViz reports optional usage statistics to the Kravitz Lab Cloudflare analytics service: visits, app version, random browser/session IDs, successful recording imports and analyses, and hours represented by their retained samples. The same recording is counted at most once per event type per page session (using local file metadata). Sample data are excluded. No recording contents, filenames, paths, coordinates, experimental metadata or analysis results are transmitted. Turn reporting off in Settings → Usage tracking; Global Privacy Control and Do Not Track are honored. Local copies do not report. The analytics dashboard is restricted to authorized users.
