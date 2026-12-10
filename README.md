# FPViz

Free, open-source, browser-based preprocessing and visualization for RWD fiber photometry recordings. No installation required.

**[Launch FPViz](https://kravitzlab.github.io/FPViz/)** · [Report a bug or suggest a feature](https://github.com/KravitzLab/FPViz/issues)

- Load a photometry CSV with optional tracking data, or explore the workflow with the built-in synthetic demo.
- Preview the original photometry traces in **Quality Control**. Drag to keep or remove time ranges, or enter their bounds manually.
- Fit double-exponential bleaching curves to the 470 nm and 410 nm channels, then use the debleached 410 nm reference to estimate and subtract motion artifacts.
- Calculate Z-scores using either the lowest percentile of a selected baseline window (25% by default) or the full corrected trace. Inspect full and zoomed traces at each step.
- Process optional tracking data to estimate speed. Detect peaks in the percentile-based Z-score trace and average complete windows around peaks within each retained period.
- Export processed data and peak times as CSV, plots as PNG, and slice bounds and processing settings as an audit JSON.

Recordings and results stay in your browser. FPViz imports and analyzes recordings in JavaScript. An internet connection is needed to load Plotly for the interactive plots. Refreshing clears the current recording and results.

## Quick start

1. Drop or browse for an RWD photometry CSV with `Time` or `TimeStamp`, `CH1-470`, and `CH1-410`. Headers can be on row 1 or 2. Choose **Load synthetic sample data** to try the workflow with demo data.
2. Drop an optional tracking CSV into the same box, either together with photometry or separately. It needs `TimeStamp` and `Position` (formatted as `X;Y` in pixels). Raw RWD photometry and tracking use milliseconds. Processed photometry with `time`, `fluorescence`, and `isobestic` (or `isosbestic`) uses seconds. Imported Z-scores and event columns are preserved as source columns in processed exports. FPViz identifies and loads the files automatically and shows both previews.
3. In **Quality Control**, drag horizontally on the original photometry trace to exclude periods. Open **More slice options** to switch to **Keep** or enter exact start and end times. Choose **Apply slice** to use the retained periods for preprocessing. Removed periods keep their original position on the time axis as gaps.
4. Open **Preprocessing** to automatically fit bleaching, correct motion, and view Z-scores. The dashboard groups bleaching correction, motion correction, and the final Z-scored trace into three columns. Changes to **Fit and baseline settings** update the relevant results automatically.
5. Review the processed traces in **Inspect**. Run **Tracking** before exporting if you want speed in the processed CSV. Use **Peaks** for peak detection and **Export** to save the processed recording and audit log.

## Validation

The JavaScript port was compared against FPViz v0.2.0 using its original Pyodide environment. Six synthetic workflows covered full and sliced recordings, artifact cuts, custom fit and baseline windows, irregular timestamps, tracking, and exports. All peak sample IDs and complete peak windows matched. The largest observed differences were 0.00141 signal units in the corrected trace and 0.00966 in percentile Z-scores. Individual fit parameters can differ when multiple parameter combinations produce nearly the same fitted curve.

The regression tests run with `node --test tests/engine.test.js`.

FPViz is a research preview. Compare its output with your RWD preprocessing notebook before relying on it for research analysis.

Developed by the Kravitz Lab at Washington University in St. Louis. [GNU GPL v3](LICENSE).
