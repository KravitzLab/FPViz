# FPViz changelog

## 0.13.1

- Fix startup when the Processing sliders are initialized before data is loaded.
- Restore tab navigation and file imports when no recording is loaded.


## 0.13.0

- Move bleaching fit and Z-score baseline settings into the Processing sidebar.
- Use 300-second fit-window sliders and a 5%-step baseline percentile slider.
- Fit the full recording and use the full trace for baseline Z-scoring by default.


FPViz tracks releases as `MAJOR.MINOR.PATCH`. Major releases mark incompatible changes, minor releases add compatible features, and patch releases cover fixes and small refinements.

## 0.12.0

- Rename Preprocessing to Processing and show the final Z-scored trace by default.
- Use a sidebar to bring each processing step into the main plot area. Remove the separate Inspect tab.

## 0.11.0

- Group preprocessing plots into three columns and remove the metric tiles.
- Accelerate solver dot products and render smaller preprocessing previews.

## 0.10.0

- Show preprocessing plots together in a responsive dashboard, with progress during computation and plotting.
- Reuse solver buffers and exponentials across fitting iterations.

## 0.9.0

- Run preprocessing automatically and open on the normalized fluorescence plot.
- Move fit and baseline settings into an expandable panel. Reuse the bleaching fit when only the baseline changes.
- Speed up the existing double-exponential solver by reusing exponentials and streamlining its inner loops.

## 0.8.0

- Show aligned photometry and tracking plots side by side in Quality Control, with shared time-range exclusions.
- Put light and dark mode in the header settings drawer.

## 0.7.1

- Import processed RWD photometry CSVs with timestamps in seconds and preserve their source Z-score and event columns.

## 0.7.0

- Rename Slice data to Quality Control and remove the separate artifact-cut tab.
- Use the tabs for workflow navigation and remove the Back and Next buttons.
- Show recording duration and sample rate in the load status.

## 0.6.1

- Place file status under the upload controls, align the three loading panes, and center the sample-data prompt.

## 0.6.0

- Automatically identify and load photometry and tracking CSVs from one drop zone or file picker.
- Use milliseconds for both file types and pair tracking files loaded before photometry.
- Simplify the upload page with a format tooltip and a sample-data prompt.

## 0.5.2

- Show the trace first in Slice data and make drag-to-exclude the default.
- Move Keep mode and exact time entry under More slice options.

## 0.5.1

- Simplify the CSV drop zone prompt.

## 0.5.0

- Drag across the original photometry traces to draft multiple Keep and Remove ranges in Slice data.
- Preview retained sample counts, edit individual ranges, and preserve gaps in downstream plots and segment-based analyses.

## 0.4.0

- Stack import options below the compact upload controls and show photometry and tracking previews alongside them.
- Show an empty-state notice when tracking has not been loaded.

## 0.3.0

- Run CSV import, slicing, quality control, preprocessing, tracking, peak detection, and exports entirely in JavaScript.
- Use second-order Butterworth sections for stable tracking filters at high orders and low cutoffs.
- Add regression checks using v0.2.0 reference outputs.

## 0.2.0

- Generate and preview synthetic recordings in JavaScript. Load Python only when a data import or analysis needs it.
- Compact the Load data page.

## 0.1.0

- Initial preview with RWD CSV import, optional tracking, recording slicing, artifact cuts, preprocessing, peak detection, and exports.
