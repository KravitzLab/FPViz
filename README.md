# FPViz

Free, open-source, browser-based preprocessing and visualization for RWD fiber photometry recordings. No installation required.

**[Launch FPViz](https://kravitzlab.github.io/FPViz/)** · [Report a bug or suggest a feature](https://github.com/KravitzLab/FPViz/issues)

- Load a whole RWD recording folder at once, or a photometry CSV with optional tracking and events data. You can also explore the workflow with the included RWD sample recording.
- Preview the original photometry traces in **Exclude artifacts**. Drag to keep or remove time ranges, or enter their bounds manually.
- Compare **Quality Control** reports side by side. Each channel has its own score, measurements, amplitude distribution, average transients and artifact suggestions.
- Fit double-exponential bleaching curves to the 470 nm and 410 nm channels, then use the debleached 410 nm reference to estimate and subtract motion artifacts.
- Process recordings with several fibers or sensors. FPViz detects each channel, asks you to name it (for example by brain region) and choose its colors, and processes and plots each channel separately. Plots of simultaneous channels zoom and pan together.
- Calculate Z-scores using either the lowest percentile of a selected baseline window (25% by default) or the full corrected trace. Inspect full and zoomed traces at each step.
- Load an RWD Events.csv and decode TTL pulses on up to four digital inputs into named event types by pulse width (for example, a 100 ms nose poke and a 300 ms pellet drop on the same input). Events appear as colored lines on the photometry traces.
- Build **derived events** from the order and timing of other events: a tone followed (or not followed) by a pellet within a window, a lever press with no earlier press, or bursts of licks grouped by the gap between them. Rules can build on each other, and events whose outcome depends on time outside the recording are counted as unmatched rather than guessed.
- Choose **measures** for any event type, such as event number, time since the previous event, latency to the linked event, licks per bout and bout duration, or the count and latency of another event type in a window. They are summarized beside the event types and exported per event in the events CSV.
- Average the processed signal around any event type in **Perievent Analysis** and view the mean ± SEM with a per-trial heatmap. Click a heatmap row or enter a trial number to see that trial on its own, with any other events in its window marked.
- Process optional tracking data to estimate speed. In **Peak Detection**, drag the prominence slider to compare mean traces and view how threshold relates to spike count and amplitude-normalized rise and fall slopes from half height to the peak (% peak/s). Each channel has a wide raw trace beside its own compact mean transient; prominence count and slope summaries sit below. Quick windows from 1m to 1h or All and back/forward controls apply to all channels; new recordings start at 5m. The first two channels use green and purple.
- Download processed data, peak times, decoded events, and perievent traces as CSV, and slice bounds and processing settings as an audit JSON, all from the **Export** tab. Save any plot as PNG from its toolbar.

Recordings and results stay in your browser. FPViz imports and analyzes recordings in JavaScript. An internet connection is needed to load Plotly for the interactive plots. Refreshing clears the current recording and results.

## Quick start

1. Drop an RWD recording folder on the upload box, or choose **Browse folder**. FPViz picks out `Fluorescence.csv`, `Track.csv`, and `Events.csv` by their columns. It skips other CSVs (such as `Fluorescence-unaligned.csv` and `Outputs.csv`) and never opens videos or other non-CSV files. Choose one recording folder at a time. Your browser may ask to confirm an "upload" of the folder, but files stay on your computer. You can also drop or browse for individual CSVs: a photometry CSV needs `Time` or `TimeStamp`, `CH1-470`, and `CH1-410`, with headers on row 1 or 2. If the file has more channels (`CH2-470`, `CH2-410`, and so on, or `CHn-560`), FPViz asks you to name each one. You can also pick the colors of each channel's traces. The names label the plots and prefix the exported columns, and you can change names and colors later with **Edit names and colors**. Choose **Load sample data** to try the workflow with the included [RWD photometry recording](Sampledata/example/Fluorescence.csv), which contains 470 nm and 410 nm traces and event markers.
2. Drop an optional tracking CSV into the same box, either together with photometry or separately. It needs `TimeStamp` and `Position` (formatted as `X;Y` in pixels). Raw RWD photometry and tracking use milliseconds. Processed photometry with `time`, `fluorescence`, and `isobestic` (or `isosbestic`) uses seconds. Imported Z-scores and event columns are preserved as source columns in processed exports. FPViz identifies and loads the files automatically and shows both previews.
3. In **Exclude artifacts**, drag horizontally on the original photometry trace to exclude periods. Open **More slice options** to switch to **Keep** or enter exact start and end times. Choose **Apply slice** to use the retained periods for preprocessing. Removed periods keep their original position on the time axis as gaps.
4. Open **Preprocessing** to run the pipeline and see the final Z-scored trace. Use the sidebar to view bleaching or motion correction and adjust the fit window in 300-second steps. The baseline percentile adjusts in 5% steps, and the pipeline updates automatically.
5. Review each channel in **Quality Control**. Open **Peak Detection** to detect peaks automatically and adjust the prominence slider to update the plots.
6. To label behavioral events, drop the recording's `Events.csv` (columns `TimeStamp`, `Name`, `State`) with the photometry file, or load it in **Event Detection**. Enter how many event types are labeled, then pick each type's input (`Input1`–`Input4`), pulse width in ms, and tolerance. The table of inputs shows the pulse widths found in the file. Leave the width blank to label every pulse on an input. Choose **Apply event types** to draw the events on the traces. Under **Derived events**, choose **Add derived event** and read each row as a sentence, for example *Tone followed by Pellet from 0 to 10 s after, marked at Tone*, or *Lick in bouts with gaps of at most 0.5 s and 3 to any events, marked at bout start*. A rule can use the pulse types and the derived types above it. Open **Measures** on any row to pick what is worked out for each event; clear **Plot** to keep a type off the traces while still using it in rules.
7. Use **Perievent Analysis** to average the signal around an event type (mean ± SEM).
8. Open **Export** to download results. Each export has its own button and becomes available once its step has run: the processed recording, detected peaks, decoded events, and perievent traces as CSV, plus the audit log as JSON.

## Interpreting the quality score

Hover over a **?**, move to it with Tab, or tap it to read an explanation. The **?** beside the grade shows how the points add up. Press Escape or tap outside to close the explanation.

The square badge on the right shows the experimental score for each channel’s retained fluorescence before motion correction or filtering. Skewness contributes up to 45 points, power at or above 2 Hz up to 25, peak contrast up to 15 and reference overlap up to 15. Open **How scoring works** to see the thresholds.

**Skewness** covers all complete five-minute blocks. FPViz subtracts a centered five-second moving average, calculates signed skewness in each non-overlapping block with variation, then takes the median with its sign. Skewness at or below 0.05 earns zero points. A value of 0.50 or above earns all 45 points. Dips can be real, but this score favors upward peaks. Blocks restart after gaps or exclusions. The other checks use the retained recording, including shorter stretches. If no block qualifies, peak contrast contributes up to 45 points, fast power up to 35 and reference overlap up to 20.

**Peak contrast** compares upward peaks to the usual variation in the retained signal after drift removal. FPViz estimates that variation as 1.4826 times the median absolute deviation. Peak height is the smaller of prominence and the rise above the local five-second median, so returning from a deep dip does not by itself count as a peak. FPViz keeps positive peaks that reach at least 3× the typical variation, spaced about half a second apart. Scoring needs at least five such peaks. Median contrast earns zero points at 3× and full points at 5×. The cutoffs are experimental. FPViz filter settings have no effect on QC. Smoothing before import can change the measurements.

**Start** and **End** show the combined scores for the first and last complete blocks. Hover over the line, tap it or use the arrow keys to see each block’s time range and points. The line uses a fixed 0–100 scale and breaks at gaps, exclusions and unscored blocks. It takes at least two complete blocks to show a trend. FPViz computes the large number separately across the retained recording, so it can differ from the average of the block scores.

**Reference overlap** measures the absolute correlation between the signal and the 410 nm reference after removing slow drift. Motion correction subtracts what the fitted reference predicts. High overlap before fitting can indicate shared movement. Overlap of 0.80 or more caps the score at 69. Missing or frozen readings trigger a separate **Check continuity** warning without a point penalty or cap. A completely flat signal scores zero.

**Strong** starts at 80, **Review** at 50 and **Poor** falls below 50. **Unscored** means a measurement is unreliable or data are insufficient. These thresholds have not been independently validated. Quiet recordings may score low and artifacts can resemble transients. Compare similar sensors and sampling rates, and inspect the traces before excluding data. FPViz never excludes a recording based on this score.

The plots describe the recording without adding points. **Amplitude distribution** shows raw samples relative to the median. Open the **Tail ratio** help to see the 1st and 99th percentiles. Their distances from zero give the ratio of the upper to the lower tail. **Raw skewness** includes slow drift.

**Average transients** starts with peaks and dips that stand out by at least three times the estimated noise. The plot defaults to **≥ 1 SD**. **All sizes** includes smaller detections. Choose 1, 1.5, 2 or 3 to require peaks above the mean and dips below it by at least that many standard deviations. Each channel uses its own mean and sample standard deviation after drift removal. This updates the averages, counts and asymmetry across channels. It leaves the score, processing and Peak Detection unchanged. Selecting larger events will naturally make the averages look larger.

The plot estimates noise from changes between samples so both small peaks and dips remain available for comparison. The counts below it include all events meeting the selected size. The legend counts only events used in the averages. FPViz samples up to 250 candidates of each kind per continuous stretch, keeping only those with a full three seconds on each side.

### Reviewing possible artifacts

In **Quality Control**, select a suggested time to see that channel’s original fluorescence and reference together. Check intervals in one or more reports, then choose **Exclude & rescore**. All channels share a timeline, so this removes the checked intervals from every channel and resets downstream processing. Compare each channel’s previous and new scores, use **Undo**, or adjust the intervals in **Exclude artifacts**. The audit JSON records the selected times and the channel that prompted each cut.

Suggestions use the original detrended traces. A sample is flagged when its distance from the median exceeds 24 times the scaled median absolute deviation (1.4826 × MAD) in either trace. FPViz groups excursions up to five seconds apart, joins edges of sustained shifts up to a minute apart and adds about one second of padding on either side. Suggestions stop at gaps. All intervals remain in the analysis until you approve their removal.

## Validation

The JavaScript port was compared against FPViz v0.2.0 using its original Pyodide environment. Six synthetic workflows covered full and sliced recordings, artifact cuts, custom fit and baseline windows, irregular timestamps, tracking, and exports. All peak sample IDs and complete peak windows matched. The largest observed differences were 0.00141 signal units in the corrected trace and 0.00966 in percentile Z-scores. Individual fit parameters can differ when multiple parameter combinations produce nearly the same fitted curve.

The regression tests run with `node --test tests/engine.test.js`.

FPViz is a research preview. Compare its output with your RWD preprocessing notebook before relying on it for research analysis.

Developed by the Kravitz Lab at Washington University in St. Louis. [GNU GPL v3](LICENSE).
