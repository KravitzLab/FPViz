# FPViz

Free, open-source, browser-based preprocessing and visualization for fiber photometry recordings. No installation required.

**[Launch FPViz](https://kravitzlab.github.io/FPViz/)** · [Report a bug or suggest a feature](https://github.com/KravitzLab/FPViz/issues)

- Open a recording, a whole folder of recordings, multiple CSVs or a ZIP. FPViz pairs tracking and events with the corresponding photometry files. Choose **Load sample data** to open all eight bundled recordings together (the original RWD example and seven with tracking and events).
- Click a tracking preview in the recording list or Load view to go straight to that recording’s **Tracking** tab. In **Tracking**, choose **Draw calibration line**, the full original trajectory appears regardless of the current time window. Drag along a known distance and enter its measured length in cm; adding or canceling returns to the previous window. Each line contributes an independent cm/coordinate-unit ratio; FPViz uses their arithmetic mean. Undo the most recent line or choose **Already cm** for pre-calibrated coordinates. Calibration lines are stored in original camera coordinates and saved in the recording audit. Review isolated jumps and optionally interpolate only short, bracketed missing camera frames. Tracking plots have fixed axes and no Plotly controls; the trajectory only accepts drawing when calibrating or excluding areas. The live preview alternates original and cleaned trajectories using the same observed-frame density colors; choose either view to pause. The filtered original and cleaned speed traces are stacked on independent y scales with a shared time axis. They show the full recording before photometry-time exclusions, using the same filter implementation as movement analysis. Draw exclusion boxes on the trajectory (stored in source coordinates); excluded frames are never interpolated and crossing transitions split speed runs. Play or scrub time using the window selector (5 s to All) and slider; change playback speed from 1× to 200× (default 20×). Click anywhere on either speed plot to jump to that time (5 s window if previously All). Focus the timeline slider and use the arrow keys to move 10% of the window (at least 1 s), or Shift + arrow to move one window; exclusions apply to the entire recording, not just the visible interval. A log-speed histogram shows raw steps outside excluded areas and the chosen limit (50 cm/s initially). The UI uses a fixed 1 Hz, second-order low-pass filter. Apply cleanup or Restore original. Ambiguous fast transitions and long gaps break speed runs. The tracking CSV records original and cleaned positions, frame status and run boundaries. Cleanup is recording-specific, optional, and does not alter photometry QC. The starting speed scale is an estimate until calibrated.
- Preview the original photometry traces in **Exclude artifacts**. Drag to keep or remove time ranges, or enter their bounds manually.
- Compare **Quality Control** reports side by side. Each channel has its own score, five illustrated checks, stability and artifact adjustments, a corrected trace and artifact suggestions.
- Fit double-exponential bleaching curves to the signal and reference channels, then use the debleached reference to estimate and subtract motion artifacts.
- Process recordings with several fibers or sensors. FPViz detects each channel, asks you to name it (for example by brain region) and choose its colors, and processes and plots each channel separately. Plots of simultaneous channels zoom and pan together.
- Calculate Z-scores using either the lowest percentile of a selected baseline window (25% by default) or the full corrected trace. Inspect full and zoomed traces at each step.
- Load an RWD Events.csv and decode TTL pulses on up to four digital inputs into named event types by pulse width (for example, a 100 ms nose poke and a 300 ms pellet drop on the same input). Events appear as colored lines on the photometry traces.
- Build **derived events** from the order and timing of other events: a tone followed (or not followed) by a pellet within a window, a lever press with no earlier press, or bursts of licks grouped by the gap between them. Rules can build on each other, and events whose outcome depends on time outside the recording are counted as unmatched rather than guessed.
- Choose **measures** for any event type, such as event number, time since the previous event, latency to the linked event, licks per bout and bout duration, or the count and latency of another event type in a window. They are summarized beside the event types and exported per event in the events CSV.
- Average the processed signal around any event type in **Perievent Analysis** and view the mean ± SEM with a per-trial heatmap. Click a heatmap row or enter a trial number to see that trial on its own, with any other events in its window marked.
- Process optional tracking data to estimate speed. In **Peak Detection**, drag the prominence slider to compare mean traces and view how threshold relates to spike count and amplitude-normalized rise and fall slopes from half height to the peak (% peak/s). Each channel has a wide raw trace beside its own compact mean transient; prominence count and slope summaries sit below. Quick windows from 1m to 1h or All and back/forward controls apply to all channels; new recordings start at 5m. The first two channels use green and purple.
- Download processed data, peak times, decoded events, and perievent traces as CSV, and slice bounds and processing settings as an audit JSON, all from the **Export** tab. Save any plot as PNG from its toolbar.

Recordings and results stay in your browser. FPViz imports and analyzes recordings in JavaScript. An internet connection is needed to load Plotly for the interactive plots. Refreshing clears the current recording and results.

For fit windows with at least 8,000 samples, FPViz can start fitting each fiber’s signal and reference while the raw preview loads. It uses up to four local browser workers. Opening Preprocessing runs the remaining steps. If workers are unavailable, FPViz calculates the same fits on demand.

FPViz remembers the fit parameters for the last eight windows on the current samples. Returning to a window reuses its parameters only when the exact sample range matches. A new recording or a change to retained samples starts a new fit history. Undoing a QC exclusion restores the matching history.

## Optional usage tracking

Like FEDViz, hosted FPViz reports optional usage statistics to the Kravitz Lab Cloudflare analytics service: visits, app version, random browser/session IDs, successful recording imports and analyses, and hours represented by their retained samples. The same recording is counted at most once per event type per page session (using local file metadata). Sample data are excluded. No recording contents, filenames, paths, coordinates, experimental metadata or analysis results are transmitted. Turn reporting off in the Usage tracking link at the bottom of the page; Global Privacy Control and Do Not Track are honored. Local copies do not report. The analytics dashboard is restricted to authorized users.

## Working with multiple recordings

Choose **Browse folder** for a directory tree, or **CSV or ZIP** for a ZIP or multiple files. You can also drop them on **Load data**. With two or more photometry CSVs, FPViz automatically preprocesses each recording and calculates its spectra, channel QC and peaks. Each file has its own time axis and fit. Dense batch traces show the minimum and maximum in each display column. For long recordings, workers first collect those ranges in 4,096 time bins. The preview leaves gaps blank and does not connect alternating highs and lows. Analysis uses the original samples.

- For RWD exports, keep each session's `Fluorescence.csv`, `Track.csv` and `Events.csv` together in its own folder. If several recordings share a folder, use matching names such as `Mouse1.csv`, `Mouse1_track.csv` and `Mouse1_events.csv`. Check import notes for unmatched files. Videos are ignored.
- In **Quality Control**, each channel has five small diagnostic graphs, its score, lost-point reasons and flag count, and a corrected Z-score trace for the entire retained recording. Amber shading marks possible artifacts. Open a recording to zoom in or review the suggested exclusions.
- Switch tabs to compare results across recordings. Search by path or sort by the lowest channel QC score or flag count. **Pause** lets the current files finish. Open a completed row for its interactive plots, use the arrows to move between results, or choose **All recordings** to return.
- Adjust the settings for one recording, then use **Apply … to all** to copy the current tab's settings to compatible recordings. Exclusions stay specific to each recording. Event decoding and perievent alignment require event files and your event definitions.
- In batch **Quality Control**, choose **Download Report** for a PDF of the current search results in the selected order. Each page holds ten recordings, with all channels together. Choose 1m, 5m, 15m (default), 30m or All for a common time axis starting at the original recording start (All uses the longest matching recording), with a Z-score scale bar per channel. Use Shared Y scale to compare amplitudes across matching recordings in the QC list and report. The shared axis uses the pooled middle 99% of retained samples (approximately the 0.5th–99.5th percentiles, with padding), weighted by sample count and calculated from compact rank summaries rather than display extrema. For PDFs, this uses the selected report duration. Unusually large peaks can extend off the axis without being excluded from scoring. QC metrics cover the entire retained recording. The PDF contains images, so use the CSV for editable values.
- **Summary CSV** has one row per channel. **Download ZIP** includes that summary and a numbered folder for each successful recording, with processed data, peaks, an audit and any decoded events or perievent results. The search box filters the view only. The ZIP lists failed recordings in `skipped.txt`.
- ZIP import supports ordinary stored and deflated CSVs. For encrypted, split or ZIP64 archives, or more than 512 MiB per CSV or 2 GiB of CSVs in one archive, extract the files first and use **Browse folder**. Opening a different batch replaces the current one.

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

## CSVs with named signal and reference columns

Use `Time` in seconds, `Fluorescence` and `Isosbestic` (also spelled `Isobestic`). Column order and capitalization do not matter. Include `Y_position` and `X_position` for tracking. FPViz displays tracking when at least two rows have both coordinates. Blanks and NaNs stay missing. A separately attached tracking CSV takes priority if it loads successfully. These headers specify no wavelengths or position units.

- **Sampling.** Ordinary measurements keep every row. Some systems update one channel per row while holding the other channel's last reading. For files with only the columns above and at least 64 rows, FPViz checks for opposite, consistent update rows with frequent changes in both channels. When it detects this pattern, it pairs adjacent measurements within each uninterrupted run and uses the fluorescence time. For example, 39.06 rows/s gives roughly 19.53 pairs/s. Position comes from the fluorescence row or, if incomplete, the reference row. Files with extra annotation columns retain every row.
- **Pauses.** The plot starts at zero and keeps gaps in elapsed time. Intervals at least 1.5 times the median row interval break pairing, filtering and peak windows. Pauses of at least one minute also create shortcuts in **Exclude artifacts → Keep**. Choose a period and **Apply slice** to fit and score it separately. By default, one bleaching fit, motion correction and normalization use all retained samples. Compare the separate periods if the baseline shifts after a pause.
- **Exports.** `TimeStamp_Original` holds the fluorescence clock and paired files also include `ReferenceTime_Original`. The audit records the clock origin, source row count, pairing, unmatched rows, gaps and position coverage. The batch summary distinguishes the duration of the retained span from the source recording time excluding gaps.

## Quick start

Choose **Help** or press **?** for the current tab. Search across topics or select **Quick start** to follow the sample recording. On a phone, tap **Topics** to browse. Press **Esc** or use the close button to return to your recording.

1. Drop a recording folder or choose **Browse folder**. You can also drop individual files or choose **CSV or ZIP**. FPViz recognizes CSVs by their columns. Your browser may ask to confirm a folder upload. The recordings stay on your computer. Use the named columns above or an RWD photometry CSV with `Time` or `TimeStamp`, `CH1-470` and `CH1-410`. Put headers on row 1 or 2. If the file has more channels (`CH2-470`, `CH2-410`, and so on, or `CHn-560`), FPViz asks you to name each one. You can also pick the colors of each channel's traces. The names label the plots and prefix the exported columns, and you can change names and colors later with **Edit names and colors**. Choose **Load sample data** to open all eight examples as a batch, including the original [RWD photometry recording](Sampledata/example/Fluorescence.csv) and seven recordings with tracking and events. Open any recording to explore its individual workflow.
   **Duplicate checks.** FPViz compares photometry content across user-uploaded files in a single import, including across ZIPs and folders. The curated bundled sample recordings skip this check. It flags identical CSVs (where browser SHA-256 is available), identical informative raw signal/reference sequences, and exact contiguous overlaps of at least 128 valid samples, even with different filenames or reset timestamps. The import notes and recording cards identify overlapping files and the longest matching segment; both recordings are kept for review. This does not detect all resampled, re-normalized, rounded or otherwise altered duplicates. Repetitive patterns and missing readings are not reliable overlap evidence. If an RWD folder contains a unique `Fluorescence.csv` and a `Fluorescence_processed.csv` whose acquired readings are verified to be fully contained in the original, FPViz imports only the original, pairs tracking and events normally, and reports the omitted derived copy. Original files are never changed.
2. Drop an optional tracking CSV into the same box, either together with photometry or separately. It needs `TimeStamp` and `Position` (formatted as `X;Y` in pixels). Raw RWD photometry and tracking use milliseconds. Imported Z-scores and event columns are preserved as source columns in processed exports. FPViz identifies and loads the files automatically and shows both previews.
3. In **Exclude artifacts**, drag horizontally on the original photometry trace to exclude periods. Open **More slice options** to switch to **Keep** or enter exact start and end times. Choose **Apply slice** to use the retained periods for preprocessing. Removed periods keep their original position on the time axis as gaps.
4. Open **Preprocessing** to run the pipeline and see the final Z-scored trace. Use the sidebar to view bleaching or motion correction and adjust the fit window in 300-second steps. The baseline percentile adjusts in 5% steps, and the pipeline updates automatically. **Exponential fit** selects Fast (default) or Legacy (the original solver). Fast initializes the bounded model from 2,048 sample-bin means and refines it on every original sample in the fit window; each signal and reference has its own fit. Short or late-start windows and poorly constrained prefix fits may use Legacy automatically. The audit records the requested method and actual solver for each channel. Choose Legacy to reproduce the previous algorithm exactly. Small numerical differences can affect downstream results; the selected fit is still extrapolated across all retained samples.
5. Review each channel in **Quality Control**. Open **Peak Detection** to detect peaks automatically and adjust the prominence slider to update the plots.
6. To label behavioral events, drop the recording's `Events.csv` (columns `TimeStamp`, `Name`, `State`) with the photometry file, or load it in **Event Detection**. Enter how many event types are labeled, then pick each type's input (`Input1`–`Input4`), pulse width in ms, and tolerance. The table of inputs shows the pulse widths found in the file. Leave the width blank to label every pulse on an input. Choose **Apply event types** to draw the events on the traces. Under **Derived events**, choose **Add derived event** and read each row as a sentence, for example *Tone followed by Pellet from 0 to 10 s after, marked at Tone*, or *Lick in bouts with gaps of at most 0.5 s and 3 to any events, marked at bout start*. A rule can use the pulse types and the derived types above it. Open **Measures** on any row to pick what is worked out for each event; clear **Plot** to keep a type off the traces while still using it in rules.
7. Use **Perievent Analysis** to average the signal around an event type (mean ± SEM).
8. Open **Export** to download results. Each export has its own button and becomes available once its step has run: the processed recording, detected peaks, decoded events, and perievent traces as CSV, plus the audit log as JSON.

## Movement and immobility from tracking

Open **Event Detection → Tracking events** with embedded X/Y positions or a matching tracking CSV. No TTL file is required. Check **Calibrate speed** against a measured distance in the video. The starting values are 17.5 cm per 720 coordinate units, with a zero-phase, second-order 1 Hz Butterworth low-pass filter. For coordinates in cm use 1 and 1. Check the thresholds against video before comparing recordings.

Choose **Apply tracking events**. Detection uses filtered speed in cm/s and elapsed seconds, with separate start and stop thresholds for hysteresis.

- **Movement onset** requires a confirmed low-speed period, then a crossing to at least 3 cm/s. Speed must remain above 1 cm/s for at least 0.5 s. The marker goes at the original crossing.
- **Movement offset** marks the first sample at or below 1 cm/s once speed stays there for at least 0.25 s. Shorter stops within confirmed movement are merged.
- **Immobility** marks the start of a continuous period at or below 1 cm/s lasting at least 2 s, ending at the first higher sample. It can coincide with an offset and can also follow slower activity. Its minimum duration must be at least the minimum stop duration.

All thresholds and durations are editable. Durations for confirmation use the time from the first to the last qualifying sample. The exported bout ends at the first sample of the next state. The preview shows the applied settings, counts, speed coverage and individual bouts. **Plot on traces** controls overlays independently of analysis and export.

Only complete bouts with observed boundaries are labeled. Missing pairs, including `-1;-1`, and timestamp intervals at least 1.5 times the median interval on either clock interrupt tracking. Interpolation is confined to neighboring valid observations. Speed, filtering and detection restart after each interruption or cut. External runs with fewer than three positions and speed runs too short for filter padding are omitted. Edge bouts and trials near gaps may therefore be underrepresented. Reapply tracking events after changing exclusions or replacing tracking.

In **Perievent Analysis**, select any of the three labels. The entire sampled trial window must have uninterrupted speed and retained photometry. In **Export**, the events CSV includes the duration for tracking events, the bouts CSV gives both clocks, the processed CSV includes calibrated speed and markers, and the audit stores calibration, thresholds, durations and coverage. Batch exports include the same files. Copy event settings only across recordings with matching calibration. TTL rules and their measures remain independent.

## Interpreting the quality score

The score favors recordings with large upward transients, low fast-frequency power and limited reference overlap. This is an experimental assumption for signals such as GCaMP and GRABDA. Genuine dips, sustained activity or a quiet session can score low. Movement can score high. Inspect the traces before excluding data.

Each channel has its own score. Peak dominance, decay / rise and power use the original retained signal with a five-second moving average subtracted to reduce slow drift. Reference overlap uses the bleaching-corrected signal and reference. Peak prominence uses the motion-corrected signal and a fixed 25% baseline. Changing Z-scoring or filtering in FPViz leaves the score unchanged. Smoothing before import can change the result.

| Check | Points | Zero points | Full credit |
| --- | ---: | ---: | ---: |
| Peak prominence (Z) | 40 | ≤ 1 Z | ≥ 6 Z |
| Peak dominance | 5 | ≤ 0 | ≥ 0.15 |
| Power below 2 Hz | 40 | ≤ 50% | ≥ 90% |
| Reference overlap (absolute r) | 15 | ≥ 0.85 | ≤ 0.05 |

FPViz linearly interpolates each factor and rounds the sum once. The lowest applicable cap limits the result (not additive). This experimental protocol is recorded as `integrated-v1` in the summary CSV. The badge remains green at 80+, amber at 50–79 and red below 50; these are illustrative review bands, not validated exclusion thresholds.

| Check | Trigger | Maximum QC |
| --- | --- | ---: |
| Raw integrity | ≥1% of samples in either channel at an observed minimum/maximum rail or repeated exactly for ≥0.5 s | 59 |
| Reference coupling | Absolute bleaching-fit r ≥0.8, or detrended raw lagged r ≥0.65 / squared-UV r ≥0.5, each at least 0.15 above zero-lag r globally or in ≥20% of eligible 60-s windows | 49 |
| Local instability | 10th/90th percentile ratio of 60-s detrended signal SD ≤0.15, or legacy five-minute stability indicator ≥5 | 49 |
| Artifact burden | Legacy artifact indicator ≥5 | 59 |

Lagged coupling uses ~4 Hz decimation, a centered 30-s mean subtraction, and ±3-s lags. These operations and local windows never bridge cuts or gaps. Each continuous run skips its first minute and reserves the final half-minute for local checks. Raw repeated values use exact imported precision. Short recordings may lack local windows. The old score eligibility requirements remain in place to avoid promoting otherwise unscorable smooth traces. No separate stability or artifact deductions are applied.

**Peak dominance** compares typical large peak heights and dip depths. FPViz ranks events at least one standard deviation (SD) in size separately in each direction. It uses up to five per minute of retained data, rounded to the nearest event with a minimum allowance of five, selected across the full interval. It takes the median of each set, P for peaks and D for dips, and calculates (P − D) / (P + D). A missing direction has size zero. A score of 0.15 means large peaks are about 35% taller than large dips are deep. A negative result earns no points.

**Power below 2 Hz** is the fraction of nonzero-frequency power below two cycles per second. FPViz averages spectra from overlapping Hann windows on the drift-reduced signal. Faster fluctuations can include real activity. Compare recordings with similar sampling rates and acquisition settings.

**Decay / rise** uses upward peaks of at least 1.5 SD. The baseline is the mean of the two flanking medians. FPViz interpolates the nearest half-height crossing on each side within three seconds, divides the time from the peak down to half height by the time from half height up to the peak, and takes the median ratio. A value of 1.20× means the fall took 20% longer.

**Reference overlap** shows the same signed Pearson correlation as the reference fit in **Preprocessing**, to three decimal places. Positive values mean the signals move together and negative values mean they move in opposite directions. Both can reflect shared movement, so points use the unrounded distance from zero. The regression and correlation use every retained pair. Each five-minute point uses only the pairs within its block, from the same bleaching-corrected traces.

**Reference overlap · 5 min bins** displays signed Pearson r on the debleached pairs before motion correction. Purple indicates early samples and orange indicates late samples. Each complete 300-second window uses all its pairs. Windows restart after exclusions and recording gaps. Short runs and incomplete tails are left blank. Flat channels have no defined correlation. In Quality Control, select a bar to zoom the corrected traces to that five-minute window. A shared response can reflect behavior, slow drift or contamination. Check raw traces and events before excluding a span. The bars do not change scoring or remove samples.

**Motion correction** defaults to linear least squares (OLS). In Preprocessing, choose experimental LOWESS to fit a robust local line along the reference amplitude axis at 81 quantile knots using up to 400 rank bins, a 40% span, tricube distance weights and two residual reweightings. Interpolation gives a motion estimate for each sample. Check event amplitudes against OLS because shared biological signal can be subtracted. The selection applies to all channels in the current recording, with a separate fit per channel, and can be copied to compatible batch rows. Switching methods recalculates corrected signals and Z-scores and clears prior peak and perievent results. The processing audit records the LOWESS curve and OLS comparator. Batch summaries add Motion_method when any file uses LOWESS.

Scores, five-minute trends, peak prominence, artifact suggestions and PCA score features always use the OLS protocol. The interactive corrected trace and processed exports use the selected analysis method.

Opening Quality Control first previews the same bleaching fit. Changing the bleaching fit window in Preprocessing can change the correlation. If the fit is unavailable the channel stays unscored and the other diagnostics remain available.

**Peak prominence (Z)** is the median local height of upward events in the unfiltered, bleaching- and motion-corrected trace, divided by the SD of its lowest 25% of samples. Events must exceed one SD of the locally detrended run and stand above both flanking three-second medians. Fewer than five qualifying peaks earn zero points. The same baseline SD is used for all five-minute blocks; changing the user Z-score baseline or bandpass does not change this metric. The limits are provisional.

**Stability and artifact indicators** retain the previous five-factor calculations internally for reproducibility of the calibrated caps. The stability indicator compares the middle 80% spread of at least three complete legacy five-minute scores, using round((spread − 10)/5) clipped to 0–10. Artifact burden uses the maximum of the historical coverage, corrected peak/UV excess overlap and extreme-excursion indicators. Neither is subtracted from the integrated score. Decay/rise remains descriptive; it does not contribute points.

**The badge** shows the entire recording. Its trend shows the integrated score and local caps for each complete five-minute block; cross-block stability is assessed only for the overall recording. Cuts and unscored blocks break the line. Existing guardrails require five upward peaks and five timed peaks, a changing reference, ≥30 s of regular data in uninterrupted stretches of ≥6 s, and ≥5 Hz sampling. A flat signal scores zero. The CSV exports protocol, base, applicable caps and diagnostics. For backwards compatibility the historical `Stability_deduction` and `Artifact_deduction` columns retain their numeric indicator values; they are **not** deducted from the new QC score. The metric was optimized retrospectively on biological response recovery under modeled degradations; a new dataset with known ground truth is needed for independent validation.


### Inspecting the corrected trace

Each QC report includes the final Z-score after bleaching and motion correction, using the baseline percentile from Preprocessing and before optional spectral filtering. Opening QC first previews this calculation without changing processing state. The two channels share the visible time range. Choose 1m, 5m, 15m, 30m, 1h or All. The default is five minutes. Step with the arrows, drag the overview to scroll, drag across the trace to zoom, or double-click to show everything. Hover to read a sample. Amber shading shows possible artifacts. Gaps and cuts break the line. Dense views preserve the lowest and highest samples per screen column. Zooming leaves scores unchanged.

### Reading the plots

- **Peak dominance** shows one dot per peak or dip selected for scoring, on a shared vertical scale in signal units (AU). The horizontal lines and labels show the arithmetic means of those sets. The score uses the two medians to limit the effect of unusually large events. A dash means that direction has no qualifying events.
- **Power below 2 Hz** displays power on a logarithmic scale in decibels. The dashed line marks 2 Hz. The percentage uses linear power, so the shaded area on the screen does not give the percentage.
- **Decay / rise** shows the mean of the measurable upward peaks aligned at their tops after subtracting each local baseline. The blue and channel-colored bars below the curve show mean rise and fall times across these peaks. Each peak is timed at its own half height. Dividing the two means can give a different answer from the median of the individual ratios used for points.
- **Reference overlap** shows a sample of the paired readings after bleaching correction and before motion subtraction. The fitted line and correlation use all retained pairs.

QC requires three continuous seconds on each side of an event. Peaks and dips are separated by about half a second within each direction. Prominence must reach at least three times the noise estimated from successive differences. Each event must also stand out from the drift-reduced mean and the median of the original signal on both sides. The smallest of these distances and the prominence determines event size. This helps prevent counting a return to baseline as a separate dip.


### Reviewing possible artifacts

In **Quality Control**, select a suggested time to see that channel’s original fluorescence and reference together. Check intervals in one or more reports, then choose **Exclude & rescore**. All channels share a timeline, so this removes the checked intervals from every channel and resets downstream processing. Compare each channel’s previous and new scores, use **Undo**, or adjust the intervals in **Exclude artifacts**. The audit JSON records the selected times and the channel that prompted each cut.

FPViz screens the original detrended traces for unusually large changes. The threshold is 24 times the scaled median absolute deviation (1.4826 × MAD) for changes in both channels within about 0.25 seconds. A change confined to one channel must reach 36 times that scale. A fluorescence-only change also needs evidence of a sharp single-sample spike, a deep drop or an abrupt sustained shift. Peak height alone cannot trigger a raw fluorescence-only flag. The separate corrected-excursion screen can flag rare, exceptionally large peaks or dips after motion correction; it may also flag true biological events, so review before excluding.

FPViz groups hits up to two seconds apart, joins edges of sustained shifts up to a minute apart and adds about one second of padding on either side. Suggestions stop at gaps. The screen can miss artifacts or flag real events. Review each interval before excluding it. All intervals remain in the analysis until you approve their removal.

## Validation

The JavaScript port was compared against FPViz v0.2.0 using its original Pyodide environment. Six simulated workflows covered full and sliced recordings, artifact cuts, custom fit and baseline windows, irregular timestamps, tracking, and exports. All peak sample IDs and complete peak windows matched. The largest observed differences were 0.00141 signal units in the corrected trace and 0.00966 in percentile Z-scores. Individual fit parameters can differ when multiple parameter combinations produce nearly the same fitted curve.

For the v0.27.1 speed update, the engine was compared with v0.27.0 on 135 recordings. Corrected traces, QC reports, peak CSVs and spectral results matched across 4,126,999 samples.

For v0.27.2, the same 135 recordings matched v0.27.1, including the processed CSVs. Eight bundled recordings also matched on event timing, trial alignment and perievent exports before and after exclusions. The comparison covered all three trial baseline options and included tracking where available.

For v0.27.3, all 135 recordings matched v0.27.2 on fits, QC reports, corrected traces, spectral results, peak outputs and processed CSVs. The comparison included a second Z-score baseline and filtered exports. Event, tracking and trial outputs also matched across the eight bundled recordings.

For v0.27.4, all 135 recordings (4,126,999 samples) matched v0.27.3 on bleaching fits and plots, corrected traces, QC reports, spectral results, peak outputs and processed CSVs. The comparison also checked changing and restoring fit windows on a subset. Event and trial results matched on all eight bundled recordings.

For v0.28.0, importing a 135-recording ZIP reproduced the individual QC scores across 4,126,999 samples. The exported archive passed integrity checks and contained 135 processed CSVs, 135 peak CSVs, 135 audits and a channel summary. A separate folder test covered nine bundled recordings with 11 channels. Two recordings were also tested with individual exclusions, shared settings, event rules and perievent analysis.

For v0.29.0, the 135 recordings reproduced the previous QC scores across all 4,126,999 samples. Browser checks covered switching scales, preserving zoom, marking off-scale peaks, scrolling the full batch and reviewing separate reports for two fibers.

Run the regression tests with `node --test tests/*.test.js`.

FPViz is a research preview. Compare its output with your RWD preprocessing notebook before relying on it for research analysis.

Developed by the Kravitz Lab at Washington University in St. Louis. [GNU GPL v3](LICENSE).
