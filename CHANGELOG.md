# FPViz changelog

## 0.45.42
- Remove the decorative horizontal and vertical plot axes from the workflow tile, hover-preview and tutorial guide illustrations. Retain labels, signal traces, baseline references and measurement guides; actual data plots are unchanged.

## 0.45.41
- Add Remove loaded files beneath the loaded-recording sort control, with confirmation and a return to the initial workflow; keep the selected processing recipe.
- Keep workflow explanations on hover only. Click adjustable tiles for compact settings (including the existing filter-off option); bleaching fit is a fixed, hover-only tile.

## 0.45.40
- Replace native workflow-step tooltips with a compact illustrated explanation below the workflow on hover or keyboard focus; hide it on mouse exit, preserve the click-to-adjust dialogs, and fit the preview to the available viewport.

## 0.45.39
- Add faded drawings from the processing step illustrations to the workflow tiles, and replace the FPX button with a subtle right-aligned text link.
- Give both active slicing rules the same muted light-blue color, including the trim slider; retain dashed styling for mixed selections.

## 0.45.38
- Simplify the initial Load data screen: align Load settings, Save settings and Restore defaults in the workflow header, remove redundant explanatory text, enlarge buttons and match desktop card heights. Animate the upload border before import, respecting reduced motion.
- Move the loaded recording count, sorting and batch progress beneath the import controls; remove the post-import Processing settings button.

## 0.45.37
- Hide the full processing workflow after loading recordings to prioritize processed previews. A compact Processing settings button in the import pane reopens the workflow if needed.

## 0.45.36
- Illustrate all processing steps in the settings popups, remove the redundant workflow help button, simplify the FPX link, and enable Save settings only for a customized processing recipe.

## 0.45.35
- Save and load portable JSON processing recipes on Load data; preserve recording-specific fit windows and slicing. Add a link to the companion FPX workflow explorer.
- Remove the selectable legacy bleaching solver and show an illustrated explanation of bleaching correction instead. Keep the existing numerical fallback for ill-conditioned fits.
- Keep the Add/Replace import pane on the left after loading and show compact processed Z-score previews, QC shields and events in the right column.

## 0.45.34
- Move the editable processing recipe onto Load data with per-step explanations. Remove photometry and tracking preview panes and use compact batch import status rows instead. Disable analysis tabs before data are loaded.
- Remove the Pre-Processing tab; open the exact Full or Slice QC report from its shield in Slice Data, retaining score components, diagnostic plots, review flags, and the processed trace. Keep batch QC plot and PDF report tools in Export.

## 0.45.33
- Align the master Include checkbox with recording checkboxes, right-align the other toolbar controls, and add separation between Redo and Show events. Simplify sorting to load order, filename, Full QC, Slice QC and Kept (highest first).

## 0.45.32
- Compact Slice Data toolbar into a single desktop row, shortening Include and Sort labels without changing their functions.

## 0.45.31
- Add display-only sort options for Slice Data (load order, filename, Full/Slice QC, retained percentage and inclusion).
- Scroll only the stacked trace lanes when they exceed the available height; keep sidebar, toolbar, column headers and aligned shared time axis stationary. Remove the site-wide research preview footer.

## 0.45.30
- Replace the welcome overlay and dimming with a single tab-bar help button. It opens Quick start before data are loaded and changes to page-specific help after loading.

## 0.45.29
- Rename Re-zero to Auto-zero and enable it for newly loaded recordings by default. Use Filter non-event data for event-window slicing.
- Simplify the trim range inputs, add left/right arrow-key panning, and replace unchecked recording QC badges with an Excluded label and slightly darker gray traces.

## 0.45.28
- Auto-zoom fits only included recordings, including when checkboxes change; excluded edits do not move the viewport. Brighten gray excluded traces and QC badges.

## 0.45.27
- Move the history buttons before Show events, the clock switches to the right, and cursor coordinates below the traces. Narrow the slicing sidebar.
- Include in analysis checkboxes now control downstream views, batch operations, and exports; excluded traces and QC badges are dimmed. Filename editing focus is independent of analysis inclusion.

## 0.45.26
- Make the Trim data card the toggle, with a green fill for active trimming; add Trim to view to retain the exact shared viewport.
- When Auto-zoom is enabled, manual removal and its history refit only when the committed global retained bounds change, including unchecked recordings.
- Narrow the desktop sidebar by 76 CSS pixels, compact Re-zero and Auto-zoom switches, and lighten available slicing history buttons.

## 0.45.25
- Make Re-zero a matching on/off switch, initially off.
- Keep batch progress below the traces and reserve a fixed width for the cursor readout, avoiding toolbar and trace jumps during drag exclusions and refitting.
- Show elapsed time and Z-score to one decimal in the hovered trace color.

## 0.45.24
- Give available Reset slicing, Undo and Redo buttons a muted blue fill while leaving disabled actions gray.
- Group Auto-zoom with Re-zero above the traces, and move the live coordinate readout after the time navigation arrows.
- While Re-zero is enabled, each successfully applied slice automatically moves its origin to the first retained sample. Translate new trims on the visible clock before applying; never rebase pending or failed edits. Undo, redo and reset follow the restored first sample.

## 0.45.23
- Give every beginner help topic an explicit, nonempty navigation label; distinguish Quality checks (QC) and Pre-Processing steps.

## 0.45.22
- Slice Data cursor reports real plotted sample time and Z-score, not pointer height; compact envelopes retain exact timestamps of represented data points without storing full recordings.
- Rename the event rule Retain only event-related data, label the duration Retain, use a single master selection checkbox, and move Re-zero to the trace toolbar. Increase desktop sidebar spacing.
- Rewrite all in-app help topics for first-time users with simple diagrams and expandable technical details.

## 0.45.21
- Add a live time/Z-score cursor beside Events. Horizontal trackpad scroll and touch swipes pan all recording traces together without changing selection; mouse drag still removes local intervals. Reuse existing canvases for smooth shared navigation.
- Simplify the sidebar to Reset slicing, Trim data and Keep around events, with event options always visible and no automatic artifact finder.
- Auto-zoom uses the earliest and latest retained datapoints across all valid recordings, including unchecked files. Manual exclusions preserve the current viewport.

## 0.45.20
- Apply the feedback link's final font and styling from the first paint to avoid a header layout shift.
- Spotlight a large New to FPViz? button in the main analysis preview area before data load, with a blue animated arrow, dimmed inactive content and unchanged upload/sample controls. Respect reduced-motion preferences and restore the normal analysis layout after import.

## 0.45.19
- Re-zero establishes a stable clock per recording; shared trim minutes are converted separately to original acquisition coordinates for each checked trace, including subsequent trims, refits and artifact edits.
- Dragging on any Slice Data trace or selection timeline always removes the dragged interval locally, preserves zoom even with Auto-zoom enabled, and uses a red-minus cursor. Remove tool selection and the hover-tip icon.

## 0.45.18
- Select Trim data for exact per-recording keep-range drags; select Reject artifacts for manual exclusion drags or use Auto-find and Remove. Selecting a tool does not alter data. The shared trim on/off control preserves endpoints.
- Re-zero optionally aligns each trace and retained events to its first retained sample in Slice Data without modifying acquisition timestamps, exports, QC, or gaps between retained intervals.

## 0.45.17
- Move Quick start into a prominent button at the right of the Load data navigation, and relabel the sample-data button.
- Move recording names above plots, use shared Full / Slice / Kept column labels, and replace the artifact-drag instruction with a subtle hover tip.

## 0.45.16
- Compact Trim data with the default-on Auto-zoom switch in its heading; rename Reset slicing and Remove data between events, and collapse event options into Settings (all events, ±1 minute).
- Find artifacts is a read-only, full-resolution candidate search. Preview amber spans, then explicitly Remove; Restore disables the rule. Threshold, scope and workflow changes invalidate stale previews.
- Align recording checkboxes in a separate column; add Select all / None and move the manual drag hint to the trace toolbar.

## 0.45.15
- Remove local QC timeline overlays and their computation from Slice Data, retaining full and sliced QC badges. Skip QC calculation in the validation-only fit.
- Auto-zoom is a default-on switch following shared slice edits and history; leave the viewport unchanged during manual artifact drags.
- Rule cards are directly clickable, green when active and gray when inactive. Move Events beside the time controls, rename the batch checkbox Apply to all, and remove colored lane-edge bars.

## 0.45.14
- Replace automatic low-QC removal with optional high-amplitude artifact detection on full-resolution processed Z (default |Z| ≥ 15, two-second padding, run-aware, one pass). QC is diagnostic only.
- Reset slice is a button. Use miniature absolute-QC shields and a retained-sample donut for all recordings.
- Around events uses only surviving event onsets; overlaps merge and no excluded time is restored. Failed batch slices are explicitly omitted from current analysis and exports rather than displaying or exporting stale selections. Undo/reset can recover the previous data.

## 0.45.13
- Drag across any trace to manually exclude artifacts without changing the shared checkbox selection or any other recording. Display a pending red mask immediately; keep pointer capture during background updates and support Undo/Redo. Single-recording plots also support horizontal artifact selection.

## 0.45.12
- Make both trim handles snap to five-minute increments, allow nearest-handle track clicks, and retain the exact acquisition endpoint.
- Add Auto-zoom to the retained original-clock bounds after processing; replace Use visible window.
- Toggle slicing rules by clicking their cards or switches. Trim disable/enable preserves per-recording endpoints and other rules; show one minutes unit.

## 0.45.11
- Slice Data: enlarge QC badges and color the sliced score by its change relative to full QC, with a signed point-change arrow.
- Adapt time ticks to seconds, minutes or hours at the visible zoom; brighten all retained event markers and add a display-only Events toggle.
- Compact Reset slice, Undo and Redo into the top sidebar row and remove the redundant Pre-Processing button.

## 0.45.10
- Slice Data: check all recordings by default, select an individual trace or subset, and auto-apply each changed rule in background workers. Coalesce repeated edits and keep the last validated trace visible until recomputation succeeds.
- Compare full and sliced QC per recording, with retained percentage and per-channel details on hover.
- Trim uses elapsed start/end minutes, with a non-destructive zoom and Use visible window button.
- Undo and redo shared and individual slicing actions, retaining original acquisition clocks and independently refitting retained data.

## 0.45.9

- Remove compact selection bars and the completed batch-result banner/legend. Drag directly across a trace to exclude a manual artifact; per-recording notes remain available.
- Share 5m, 15m, 30m, 1hr and All time windows across the batch with paging arrows. Label elapsed time in hours with half-hour ticks on longer views. Display only events retained by the current slice and selected event inputs, without changing the underlying source events.

## 0.45.8

- Move shared slicing controls into a compact left sidebar and display color-coded, aligned traces with local QC, event markers and manual exclusion bars. Fit up to ten recordings in one desktop viewport without a large selected-recording card. Full detail is optional.
- Apply common rules independently to every recording, even when the highlighted source lacks a requested event. Preserve recording-specific manual exclusions and keep prior selections for incompatible files.

## 0.45.7

- Stack all loaded recordings on Slice Data, automatically opening the first in file order. Edit each recording in place with one interactive engine; remaining recordings use lightweight original-clock processed traces, local QC and event previews. Remove the recording pager on this tab and compact the four slicing controls.

## 0.45.6

- Make cumulative QC shields interactive cards: full recording reset, dual-handle time trim, optional local QC threshold rejection, and event-centered retention. Drag the timeline for recording-specific manual exclusions.
- Apply slicing rules across the batch, recomputing low-QC periods and event windows independently per recording. Keep individual manual exclusions and skip incompatible selections with a warning.

## 0.45.5

- Verify current 70/30 processed-signal QC against the shared scorer, including independent duration-weighted continuous runs and stage/apply parity. Correct outdated numerical, UI and tracking regression tests.
- Restore safe batch QC diagnostic reuse only for the same recording, cuts, fit coefficients, correction and effective filter. Rebuild the trace for the current baseline; re-evaluate advisory event flags.
- Correct scored QC waveform and amplitude labels to fluorescence units (AU), keep analysis previews in Z-score, and clarify that filtering/reference correction can change QC. Preserve missing-event review flags in staged slicing previews.

## 0.45.4

- Fix staged previews after opening a preprocessed recording by copying channel metadata without the runtime artifact cache.

## 0.45.3

- Replace Slice Data controls with four selectable, cumulative QC badges: all data, remove artifacts, time limits, and around events. Show independently refitted QC and retained fraction for each stage; keep one plot and timeline. Intersect event windows with the prior time and artifact filters, and commit only on Apply slice.

## 0.45.2

- Simplify Slice Data to one processed trace with local QC and source events on the original clock. Add a draggable keep/exclude timeline, symmetric event windows (default ±1 minute), compact before/after scores and optional precise range/QC settings. Suggestions remain drafts until Apply & rescore.

## 0.45.1

- Mark the FPViz wordmark as beta software in active development.

## 0.45.0

- Add Slice Data immediately after Load: choose raw-event inputs with customizable pre/post windows, score event regions, inspect local QC windows and review suggested exclusions, then apply or undo slices with before/after scores. Open individual recordings from the batch Slice Data tab.
- Score each eligible continuous retained run independently and average component points by duration; report scored coverage, and leave runs shorter than 60 seconds unscored. Preserve the original time axis and the selected intervals for fitting, filtering, event alignment and export.

## 0.41.0

- Standardize new downstream photometry analyses on a fixed 2 Hz zero-phase low-pass (no high-pass). Keep manual fixed cutoffs and filter-off for prespecified analysis, preserve original corrected data and show explicit fallback for incompatible clocks. The integrated-v1 QC score and local-noise/reference diagnostics remain unchanged, independent of analysis filtering.
- Remove retired adaptive-cleanup/cutoff export columns and label local-noise diagnostics explicitly. Document real cue, synthetic denoising and 147-recording shape-threshold sensitivity comparisons in Help and the README, including sensor-specific limitations and the rationale for simple fixed metrics.

## 0.40.8

- Simplify batch QC headers with a single recording identity, no visible duration or sample rate, and retained event/gap status. Clarify the 6 Z full-credit prominence marker in the Peaks help.

## 0.40.7

- Simplify the Peaks QC thumbnail: positive and negative count/median labels sit above and below their corresponding distributions; retain the range and off-screen counts in the accessible tooltip.

## 0.40.6

- Simplify the header to the FPViz wordmark without the adjacent logo.

## 0.40.5

- Consolidate Spectral Analysis into the Preprocessing frequency-filtering view and expandable Noise QC power spectrum; retain all manual filtering, batch copy and comparison behavior with unchanged QC scoring.
- Use a true black dark-mode background with neutral charcoal cards and unchanged light mode.

## 0.40.4

- Zoom the mirrored Peaks QC distribution using a lower-tail bound and shared directional 90th-percentile upper bound, with no fixed 7 Z minimum. Expand vertical plotting space without changing normalization, bandwidth, peak counts or QC scoring.

## 0.40.3

- Overlay full-event mirrored histograms and KDEs in Peaks QC. Tighten the magnitude scale to the larger directional 95th percentile (rounded up, minimum 7 Z), disclose off-scale event counts and retain full medians, counts and unchanged QC scoring.

## 0.40.2

- Simplify the Peaks QC tile with mirrored corrected positive and negative kernel density estimates on a shared magnitude and density scale. Keep full counts, medians and existing scoring unchanged.
- Retire adaptive photometry cleanup and experimental cutoff. Retain the local noise diagnostic and unchanged QC score; manual spectral filters and tracking cleanup remain available.

## 0.40.1

- Experimental adaptive cutoff option (2–12 Hz, limited by sampling rate): estimate local signal bandwidth above the spectral noise floor, smoothly interpolate zero-phase low-pass filters, and preserve the existing noise-gated blend. The original 2 Hz adaptive cleanup remains the default; QC points are unchanged.

## 0.40.0

- Add a local, pre-cleanup noise diagnostic to QC: mean index, noisy-time percentage and retained-time timeline. Existing QC points and caps are unchanged.
- Optional adaptive noise cleanup in Preprocessing/Spectral: blend the original corrected Z-score with a second-order zero-phase 2 Hz low-pass using local 12 s noise estimates. Preserve original columns; use the selected cleaned trace for peaks and Z-scored perievent analysis. Record the method in audit and batch summaries.

## 0.39.3

- Present three QC criteria: Peaks (45 = prominence 40 + dominance 5), Noise (40), and Reference overlap (15), including batch overview and point losses. Keep all existing score calculations, eligibility, caps, PCA features and exports unchanged.
- Compare matched corrected upward and downward event magnitudes on one shared Z scale with counts and full-distribution medians. Negative events are descriptive only.

## 0.39.2

- Remove the tracking settings/histogram/summary panel. Fixed cleanup preview and Apply defaults: 50 cm/s, 0.5 s, isolated jump removal and short-gap repair enabled. Existing applied settings are retained until cleanup is applied again.
- Render timeline seeks immediately, coalescing repeated inputs while a draw is in progress rather than waiting for the arrow key to be released.

## 0.39.1

- Consolidate artifact selection, preview, apply, restore, undo and navigation in one compact QC panel. Use a single artifact preview across channels, and apply selections without a confirmation popup.
- Extend suggested exclusions by 4 s on each side, clipped to uninterrupted retained periods. Keep the existing QC detection and scoring bounds unchanged.
- Focus the tracking timeline after play or pause so arrow keys immediately seek.

## 0.39.0

- Use a subtle tint for tracking preview links, retain keyboard focus feedback, and remove the hover tooltip. Start silent sample downloads at DOM readiness and resume when the page or network becomes eligible; distinguish fetching from opening cached samples.

- Reorder the workflow to Load → Quality Control → Tracking → Preprocessing. Merge manual keep/remove ranges and per-channel opt-in artifact suggestions into one QC draft; apply and rescore in place, or apply selected cuts before moving to Tracking. Display the recommendations on each raw trace and preserve the existing corrected traces, score, review, PCA and batch reports.
- Use retained QC periods in tracking trajectory previews, density, raw-speed histogram, original/cleaned filtered speeds and cleanup. Preserve original camera frames in the audit CSV with a distinct excluded_qc status; QC boundaries split tracking runs and cannot be interpolated. Preserve calibration and spatial masks when QC changes.

## 0.38.8

- Click either filtered speed plot to seek the trajectory window, including between data points. Preserve its selected duration (use 5 s from All) and stop playback.
- Show all original tracking when drawing a calibration line and return to the prior time window after adding or canceling.
- Default playback to 20× with speeds through 200×. Align the trajectory and stacked speed plots and collect tracking actions in one shared compact toolbar.

## 0.38.7

- Click or tap a tracking preview in the recording list or individual Load view to open that recording directly in Tracking. Keep the photometry preview and recording Open actions unchanged.
- Start timeline playback at 10×, with an inline 1×–50× rate selector that can be changed during playback. Remove the density key and redundant speed heading; retain the same colors and filtered speed traces.
- Lock Tracking plot axes, hide Plotly modebars and disable ordinary plot gestures. Only the explicit calibration and exclusion drawing modes interact with the trajectory; speed panels are read-only.
- Make the timeline keyboard-navigable after clicking it: arrows move 10% of the selected window (minimum 1 s), Shift + arrow moves a full window.

## 0.38.6

- Calibrate directly on the trajectory: draw a line and enter its measured length in cm. Average the cm/unit factors across multiple lines, preserve camera coordinates and save line measurements in the recording audit. Remove the coordinate histogram and manual coordinate-unit fields from Tracking.

## 0.38.5

- Stack original and cleaned filtered speed with independent scales and a common time axis. Preview uses the movement-analysis filter on the full recording. Keep the raw speed histogram for the jump threshold and default it to 50 cm/s. Add real-time timeline playback, 5/10/15-second windows, and faster 700 ms trajectory comparison.

## 0.38.4

- Draw reversible recording-specific spatial exclusions on the Tracking trajectory. Excluded source frames cannot be repaired, and transitions across excluded areas break speed runs. Scrub time windows with full-recording context and a shared density scale. Compact coordinate and speed histograms help choose calibration and jump thresholds. Fix the UI speed filter at 1 Hz, order 2.

## 0.38.3

- Skip content-duplicate checks when loading the eight curated bundled sample recordings. User uploads retain all existing duplicate and overlap checks.

## 0.38.2

- Simplify the Tracking detail page with instant preview updates, a single shared-density trajectory plot, optional slow original/cleaned comparison, a compact always-visible settings grid, and an always-visible speed comparison. Automatic comparison pauses off-tab and respects reduced-motion preferences.

## 0.38.1

- Smooth the tracking density colors along preview trajectories instead of changing color at histogram-cell edges. Keep exact observed-frame counts and preserve gaps. Use compact, responsive tracking review rows with contained canvases and wrapping status text.

## 0.38.0

- Add opt-in per-recording tracking calibration, source-frame jump review, conservative short-gap interpolation, before/after position and raw speed plots, reversible cleanup, and frame-level CSV audit. Tracking-derived movement uses the applied calibration; signal QC is unchanged.

## 0.37.5

- Color the translucent tracking trajectory by local observed position density, from lavender to pink to gold. Remove the filled density heatmap; preserve missing-frame breaks and spatial aspect ratio.

## 0.37.4

- Silently prefetch bundled sample files after initial page load, with two low-priority requests at a time. Reuse pending/completed downloads when the sample button is clicked; skip data-saving and very slow connections. Do not import, analyze or report sample usage until clicked.

## 0.37.3

- Show translucent tracking trajectories over a color heatmap of observed camera-frame density in recording previews; exclude missing positions and preserve equal spatial scales.

## 0.37.2

- Make tracking paths brighter, with light purple in dark mode and a contrasting purple in light mode, including batch previews.

## 0.37.1

- Show the reference overlap time course in complete five-minute bins; selecting a bin zooms the corrected trace to the same span. QC score and motion correction are unchanged.

## 0.37.0

- Show recording time on reference scatterplots and signed one-minute correlations. Select a minute in QC to inspect the corrected trace.
- Add optional robust LOWESS motion subtraction for single recordings and batches. Keep linear OLS as the default and preserve the integrated QC protocol.

## 0.36.3

- Load the original sample and all seven tracking samples together with one Load sample data button; exclude sample batches from usage recording counts.

## 0.36.2

- Add seven anonymized real sample recordings with paired tracking and event files, spanning signal QC and tracking quality. Retain the original single-recording sample.

## 0.36.1

- Verify and omit redundant RWD processed fluorescence copies before pairing tracking and event sidecars.
- Flag exact duplicate CSVs and verified identical or overlapping raw fluorescence/reference sequences across a batch import; report shared sample counts and coverage without automatically excluding ambiguous recordings.

## 0.36.0 (candidate)

- Experimental integrated-v1 QC: 40% peak prominence, 40% low-frequency power, 15% reference cleanliness, 5% peak dominance; apply the lowest of raw integrity, reference coupling, local instability and artifact burden caps. Preserve legacy eligibility and diagnostics; no additional deductions.
- Apply the protocol to batch, individual reports, trends and CSV exports; reject old cached QC reports.

## 0.35.12

- Add tracking-derived movement onset, movement offset and immobility in Event Detection, with calibrated speed, configurable hysteresis and dwell times, bout previews, perievent trials and single-file and batch exports.
- Split tracking interpolation, velocity and filtering at missing observations, clock gaps and exclusions. Require complete observed bouts and uninterrupted tracking windows. Existing TTL rules stay independent.

## 0.35.10

- Add approximate QC score contours in 10-point steps to the PCA biplot, and overlay channel-weighted corrected positive transient waveforms by score band on a common Z scale. Report fit R²; no change to QC scoring.

## 0.35.9

- Wait for the entire batch to finish QC before computing PCA. Show live processing progress and a resume control when paused; closing the dialog cancels the PCA request.

## 0.35.8

- Show the first 15 minutes in the QC PCA preview using the pooled middle-99% corrected Z-score scale across plotted channels. Connect trace samples and envelope bins while retaining genuine gaps.

## 0.35.7

- Replace obstructive QC PCA hover labels with a fixed filename, QC score and first five minutes of corrected signal above the plot. Hover or click a channel dot; the preview persists on mouseout. Use cached batch windows and preserve artifacts and gaps.

## 0.35.6

- Add a QC PCA biplot for loaded recording channels, colored by total QC, with standardized measured QC factors and applied penalty factors, correlation loading arrows, explained variance, and a numeric loading table. Omit incomplete channels and constant factors.

## 0.35.5

- Keep the QC badge to one Artifacts deduction, with the label opening artifact review when flags exist. Move excursion severity and interval details out of the badge.

## 0.35.4

- Make QC tiles shorter with the score and trend side by side, no repeated Y-axis title, and two columns of deductions. Artifact explanations use the full tile width.

## 0.35.3

- Flag rare excursions that survive motion correction, comparing their size with the usual large excursions in five-second blocks. A brief extreme excursion can now deduct 2–10 points even if total flagged duration is tiny. The largest of the burden, UV overlap and excursion deductions is used; no double charging.
- Identify corrected excursions and their size in the score tile and review list.

## 0.35.2

- Simplify the QC tile to a bare score and a consistently visible, labeled QC trend, including single-window and too-short recordings. Remove empty flag labels.
- Show all five checks, stability and artifact deductions in a consistent order including zero losses, color by severity, and identify the largest contributing artifact intervals with a quick link to review them. The score itself is unchanged.

## 0.35.1

- Deduct up to 10 additional QC points for flagged retained-sample burden or excess corrected-peak overlap with UV artifact intervals, taking the larger penalty rather than adding both. Five existing checks and stability calculations are unchanged.
- Enlarge single-recording and batch QC score tiles and list exactly where points were lost, including the reference cap, stability and artifact deductions. Add artifact diagnostics to the summary CSV and describe provisional thresholds in the guide.

## 0.35.0

- Add Fast and Legacy double-exponential fitting to Preprocessing. Fast initializes each signal/reference fit independently from 2,048 sample-bin means and refines the same bounded model on every sample of the selected window using analytic derivatives.
- Fast is the default in the browser. Short or late-start windows, poorly constrained prefix fits and failed accelerated solves use the original solver. Legacy preserves the previous calculation. The audit records the requested method and actual solver for every fitted channel.
- Preserve fit-window controls, batch apply-to-all, QC previews and export; cache keys separate solver choices and workers use the selected method. Numerical optimization paths can produce small differences in scientific metrics.

## 0.34.9

- Cache sparse raw artifact candidates per immutable batch acquisition, preserving them across changes to exclusion ranges and bleaching windows. Rebuild flagged intervals and masks on the retained samples, without repeating raw screening.
- Visit sparse artifact hits in acquisition order rather than scanning the whole recording for their indices. Keep the full scan for dense candidates and cap the saved cache at 4,096 hits per channel. Artifact thresholds, flags, trace scales and QC metrics remain unchanged.

## 0.34.8

- Restore full QC diagnostics from a processed batch recording when opening its interactive detail view. Rebuild only the corrected trace for the current baseline; never retain full corrected sample arrays in the batch QC cache.
- Require identical acquisition, exclusions, fit window and bleaching coefficients for reuse. QC metrics, artifact suggestions and scores are unchanged.

## 0.34.7

- Reuse exact downsampled interactive plot coordinates and ranges for up to three recently viewed windows per immutable signal. Keep cache keys sensitive to time bounds, cuts, masks, sampling and plot limits.
- Copy compact preview buffers directly rather than serializing them through structured cloning. Full-resolution data and scientific results are unchanged.

## 0.34.6

- Pipeline batch ZIP export across up to two workers, preserving recording order, skip reporting and bounded memory while preprocessing overlaps compression.
- Compute ZIP CRC in the same streaming pass as compression. Keep the uncompressed fallback and integrity checks.
- Refresh asset version queries so browsers load the updated processing and export code.

## 0.34.5

- Reuse batch QC summaries when the immutable acquisition, retained samples and exact bleaching coefficients match. Changes to baseline, filtering, peak settings and events no longer repeat these checks.
- Restore cached bleaching parameters directly, even for recordings too short for background fitting. Skip unchanged raw previews and unnecessary batch card reordering.

## 0.34.4

- Accelerate shared QC and report axes by merging only the required weighted tail ranks of the already-sorted recording summaries. Shared 99% limits remain identical.
- Stream ordinary unquoted CSV files through native string scanning and reduce redundant numeric validation, keeping quoted/multiline CSV support and decimal-only parsing.

## 0.34.3

- Speed up exact percentile range calculations by selecting ranks in disjoint partitions instead of repeatedly scanning entire traces. Reuse compact full-length previews and skip batch motion/transient plots that are never displayed.
- Reuse QC median workspaces and limit per-window prominence summaries to the relevant events. QC thresholds, scores, corrected signals and plot ranges are unchanged.

## 0.34.1

- Move usage tracking into a footer link with a privacy disclosure and opt-out dialog.

## 0.34.0

- Add optional FEDViz-style usage reporting for visits, successful imports and analyses, with privacy settings and a separate FPViz app identifier. No experimental data are transmitted.

## 0.33.3

- Order the QC checks by peak prominence, decay/rise, peak dominance, low-frequency power and reference overlap in both views and PDF reports. Scores are unchanged.

## 0.33.2

- Use the pooled middle 99% of retained readings for shared QC axes in the list and PDF, with compact sample-weighted rank summaries. Extreme peaks no longer dominate shared scales.

## 0.33.1

- Recalibrate peak prominence to 1–6 Z from QC report reviews; retain all five equal weights and the existing stability adjustment.

## 0.33.0

- Use five equal 20-point QC checks, adding typical positive peak prominence after motion correction in fixed baseline Z units.
- Include peak prominence and the reason a channel is unscored in batch PDF and CSV reports.

## 0.32.2

- Choose 1m, 5m, 15m (default), 30m or All for the QC report, with a common time axis across recordings.

## 0.32.1

- Show the first 15 minutes in QC PDF traces, on a fixed 0–15 minute axis, with a Z-score scale bar on each channel. Add a Shared Y scale checkbox for the batch QC list and PDF. QC measurements remain based on the full retained recording.

## 0.32.0

- Download a PDF from batch Quality Control with ten recordings per page, in the current sort and search order. Each channel includes its corrected trace, QC metrics, score and flag count.

## 0.31.0

- Add a searchable guide with help for each tab, a sample walkthrough, seven illustrated examples and troubleshooting tips. Choose Help or press **?** to open it.

## 0.30.0

- Show the amplitude range in each column of dense batch traces to preserve brief extremes and avoid artificial zigzags.
- Require stronger evidence for isolated artifact flags, protect large fluorescence transients and group nearby flags more narrowly. Preserve abrupt drops at recording gaps.

## 0.29.3

- Align raw traces across batch previews. Reserve one tracking panel per recording and show “No tracking” when position data are unavailable.

## 0.29.2

- Default to Auto scaling using channel-specific QC flags and an extra check for very deep dips. Keep every unflagged upward peak in view.
- Add All peaks to include even flagged peaks while keeping the Auto lower limit. Add a Middle 99.9% option. All changes are display only.

## 0.29.1

- Default trace axes to the middle 99% of amplitudes so fewer peaks and dips are cut off.
- Move the Y scale menu next to each trace title. Keep each recording’s choices when switching tabs or opening the same plot from batch view. Middle 90%, Trim ends and Full range remain available.

## 0.29.0

- Show four diagnostic graphs, the score and stability trend, flags and the full corrected trace for every channel in batch Quality Control. Load the graphics as each recording scrolls into view.
- Default trace axes to the middle 90% of amplitudes before reducing preview points. Use **Trim ends** to ignore only the first and last 5% in time or **Full range** to see all extremes. Scaling affects only the display.
- Mark off-scale peaks with triangles in Peak Detection.

## 0.28.1

- Recognize Time, Fluorescence and Isosbestic in any order, with optional X/Y tracking. Support single files, folders and ZIPs.
- Detect alternating readings, preserve both clocks, and report the paired sample rate and unmatched rows. Keep the signal preview full width when position data are absent.
- Preserve recording gaps during pairing, plotting, filtering and peak detection. Choose a period in Exclude artifacts to analyze either side of a long pause separately.

## 0.28.0

- Load multiple CSVs, a folder tree or a ZIP and process each recording independently in the browser. Pair tracking and event files by folder and filename, and flag ambiguous matches.
- Compare compact previews across all nine tabs, search by path, sort by QC or flags, and open a recording to inspect the full plots. Show each fiber separately and use the full width when tracking is absent.
- Apply a recording’s preprocessing, filter, peak, event or alignment settings to compatible files. Keep artifact exclusions local to each recording.
- Download a channel summary CSV or one ZIP with the full results and audit for each recording.

## 0.27.4

- Speed up double-exponential bleaching correction by reusing working memory and reducing the number of passes through the samples. Keep the same fit model, tolerances and sampling rate.
- Start fitting while the raw preview loads. Reuse browser workers for nearby adjustments and draw the results without waiting an extra frame for every processing step.
- Remember the last eight fit windows for the current samples. Return to a previous window or undo a QC exclusion without solving the same curves again. Keep each fiber’s own signal and reference separate.

## 0.27.3

- Read timestamps and channel values as numbers during CSV import and reuse the event count until the retained samples change.
- Speed up the bleaching fit, motion correction and first QC calculation. Changing only the Z-score baseline updates the corrected trace while keeping the QC checks.
- Reuse Fourier transform tables across channels and five-minute windows. Reduce copying during forward and reverse filtering.
- Draw the latest QC scroll position once per animation frame and keep the overview in place while scrolling.

## 0.27.2

- Reuse the previous QC report for immediate Undo when retained samples, fit and baseline settings match. Avoid redrawing an unchanged artifact preview.
- Speed up trial alignment and calculate shared heatmap color limits once per analysis. Keep the same trial values, means, error bands and colors.
- Draw only the event markers visible in Peak Detection and keep the full counts in the legend. Measure overlapping event windows without copying every matching timestamp.
- Copy retained intervals in blocks, skip sorting chronological tracking files and prepare processed and perievent CSV downloads in small batches.

## 0.27.1

- Read CSVs directly into columns and prepare bleaching fits in parallel while the raw preview is open. Cancel outstanding fits if the recording or retained time range changes.
- Reuse QC results, peak waveforms and unfiltered spectra. Changing a threshold or filter updates the existing plots.
- Reduce temporary arrays during filtering, median calculations and event alignment. Keep the original sampling, fit equations and QC scoring rules.

## 0.27.0

- Put each corrected Z-score trace below its QC score. Synchronize time presets, scrolling and drag zoom across channels. Select a five-minute score or jump directly to the lowest one.
- Deduct up to 10 points for variation between five-minute QC scores. Keep the original four checks and show the calculation in the stability help. Short recordings and unscored windows receive no penalty for missing evidence.

## 0.26.0

- Show each selected peak and dip with mean sizes, display spectral power in dB, and replace the example transient with the mean of the timed upward peaks and their average rise and fall durations.
- Label reference overlap as measured before motion correction. Keep the same four scores, weights, cutoffs and five-minute calculations.
- Remove the separate amplitude and transient panels. Keep artifact review and rescoring available for each recording.

## 0.25.0

- Show the same signed correlation to three decimal places in Reference overlap and the UV–fluorescence fit. Use the strength of that correlation for points, including negative correlations. Calculate each five-minute result from its portion of the same bleaching-corrected traces.
- Preview the bleaching fit when Quality Control opens first. Reuse that calculation in Preprocessing without changing the recording or marking it processed. If a fit fails, keep other channels and diagnostics visible.
- Add four compact graphs under the measurements. They show typical peak and dip sizes, spectral power split at 2 Hz, an example peak with both half-height times, and the reference scatter with the fitted line.

## 0.24.0

- Score the relative size of upward peaks and dips, power below 2 Hz, and the time peaks take to fall compared with their rise. Keep reference overlap as a separate check with full credit only below 0.05. Use the same weights for the whole recording and each five-minute block.
- Require events to stand out from the signal on both sides. Average every qualifying event with a complete window. The legend and counts now agree. Count balance is separate from peak dominance.
- Simplify channel headings and score cards, align labels with their help buttons and move the scoring guide below the plots.
- Show the signed correlation for the UV–fluorescence fit. Explain why the quick changes measured by QC can have a different correlation. Remove a redundant sampling step for scatter dots.
- Test simulated changes in pulse direction, shape, amplitude, noise, sample rate, shared motion and isolated artifacts.

## 0.23.0

- Move each channel’s score to a square badge on the right. Show the combined score for each complete five-minute block inside the badge, with Start and End values and details on hover, tap or keyboard focus.
- Score upward peaks only. Keep the sign of median skewness and replace transient SNR with peak contrast against typical signal variation. Keep gaps and frozen readings as warnings and remove the continuity points and cap. Redistribute those points among skewness, fast power and peak contrast. Reference overlap retains its weight and cap.
- Default average transients, counts and asymmetry to events at least one standard deviation from the mean. Link the event size selector across channels. The selector leaves scores and peak detection unchanged.
- Align plot headings, simplify help and show the percentile guides only while Tail ratio help is open.

## 0.22.2

- Add **?** help throughout each Quality Control report. Hover, focus or tap to see the score calculation, individual thresholds, plot definitions and artifact review instructions.
- Explain why the two skewness values differ and why the average transient plot uses fewer events than the totals below it. Scoring and detection are unchanged.

## 0.22.1

- Show one Quality Control report per channel. Compare scores, diagnostic plots and artifact suggestions side by side on desktop or stacked on narrow screens.
- Review flagged intervals across reports in one pass. Excluding checked times updates every channel’s score together. Undo restores the previous selection.

## 0.22.0

- Give detrended skewness the largest share of the experimental quality score. Calculate it in complete five-minute windows and keep the four original checks for recordings without a full window.
- Flag unusually large fluctuations in fluorescence and the UV reference. Inspect both traces, choose intervals to exclude and see the updated score. Undo restores the previous selection.
- Preserve manual ranges and original timestamps. Record approved QC exclusions in the audit JSON.

## 0.21.0

- Add a per-channel Quality Control badge with an experimental score out of 100. Show how transient SNR, high-frequency power, reference overlap and continuity contribute to each score.
- Flag gaps and flat stretches in retained data. Explain low scores and show when there is too little information to score a channel. Manual exclusions do not count as gaps.

## 0.20.9

- Show a median-centered amplitude histogram with percentile guides and signed average transients in Quality Control. Remove the power spectrum and time trend from this tab.

## 0.20.8

- Fix first-render chart sizing in Quality Control and condense the page to a channel view, three diagnostics, and one selectable trend.

## 0.20.7

- Add independent low and high cutoff sliders that apply automatically. The spectral plots show only the filter currently in use.

## 0.20.6

- Draw peak traces from the visible time window so zooming restores sample detail. Peak detection and summaries still use the full retained recording.

## 0.20.5

- Simplify the spectral controls and add time presets and navigation for the trace preview.

## 0.20.4

- Use the included RWD photometry recording for Load sample data.

## 0.20.3

- Restore the bleaching fit and related processing methods.

## 0.20.2

- Move Spectral analysis after Preprocessing and compute its spectrum and trace preview from the processed Z-score.
- Apply the optional bandpass to the processed Z-score, preserve the unfiltered preprocessing output, and use the filtered trace for Peak Detection and Perievent Analysis.
- Run preprocessing automatically when opening Spectral analysis if it has not run yet.

## 0.20.1

- Replace the narrow notch control with adjustable low/high bandpass cutoffs.
- Apply the optional zero-phase Butterworth bandpass to the motion-corrected trace before Z-scoring, leaving raw channels and fit inputs unchanged.
- Show a first-60-second, mean-centered raw-trace preview alongside the power spectrum, overlaid with the selected bandpass preview; show the processed corrected/bandpassed spectra after processing.
- Shorten the spectral instructions, fill the channel panel width, and include the signal wavelength in the legend.

## 0.20.0

- Add a Spectral analysis tab with power spectra for the original signal and 410 nm reference, sample-rate and timing-jitter diagnostics, and prominent frequency peaks.
- Add an optional zero-phase notch filter selected from the spectrum. It is off by default, applies before bleaching and motion correction, and can be removed to restore the unfiltered data.
- Keep the original uploaded values in the raw preview and warn that filtering both channels may remove real biological signal.


## 0.19.2

- Shorten Processing plots to 180 px (210 px for final Z-scores) so more of the workflow fits on screen.
- Reduce axis label size, plot margins, and grid contrast for cleaner traces.

## 0.19.1

- Render the signal-quality charts with SVG so a large set of plots cannot exhaust the browser's WebGL context limit.

## 0.19.0

- Rename the slicing workflow tab to Exclude artifacts and add a separate Quality Control tab after Preprocessing, replacing the Tracking tab.
- Add six per-channel signal metrics: skewness, excess kurtosis, percentile tail ratio, median transient SNR, high-frequency power fraction, and transient asymmetry.
- Add amplitude distributions and power spectra with the 410 nm reference, positive/negative average transient waveforms, and six metrics tracked across five-minute windows.
- Explain that these descriptive measures are context for review, not automatic recording-exclusion criteria.

## Unreleased

- Add derived events in Event Detection: context rules (followed by, not followed by, preceded by, not preceded by, within a time window) and bout rules (events grouped by a maximum gap, with a minimum and maximum size). Rules can use earlier derived types. Outcomes that depend on time outside the recording are counted as unmatched.
- Add per-event measures for any event type, including event number, time since the previous and until the next event, latency to the linked event, linked event count, span, rate and gaps, and comparisons that count or time another event type in a window. Measures are summarized after applying and exported as extra columns in the events CSV; the rules and measures are saved in the audit JSON.
- Add a Plot checkbox to keep an event type off the traces while still using it in rules.

## 0.18.7

- Restore the distinct green and purple channel palette when remembered channel signal colors are identical or too similar in hue.
- Keep the corrected channel colors in browser preferences after saving, instead of overwriting them with the pre-correction color choices.

## 0.18.6

- Restyle time-window controls as a subtle chart toolbar and shorten channel and transient plots to reduce scrolling.
- Prevent duplicate remembered channel colors from making both traces green; duplicate colors reset to distinct channel defaults (green and purple).


## 0.18.5

- Use distinct green and purple colors for the first two channels.
- Add shared 1m, 5m, 15m, 30m, 1h, and All time windows with backward/forward navigation above the raw channel plots; default to the first five minutes.


## 0.18.4

- Arrange Peak Detection as one row per channel, with a wide raw trace beside a compact mean transient plot.
- Place prominence count and slope summaries beneath the channel rows.


## 0.18.3

- Make two-channel peak plots easier to read: show a compact legend for the selected channel traces, keep the 20 threshold curves visible without listing each one, and color summary points by channel with the selected threshold emphasized.


## 0.18.2

- Measure amplitude-normalized rise and fall slopes from half height to the peak, focusing both summaries on the waveform region closest to the peak.


## 0.18.1

- Replace rise and fall times in the prominence summaries with amplitude-normalized rise and fall rates (% of peak amplitude per second).
- These normalized slopes describe waveform speed without depending on the peak's absolute size.


## 0.18.0

- Add scatter summaries below the peak waveform for spike count, mean rise time, and mean fall time across prominence thresholds 1–10.
- Mark the selected prominence in the summary plots and remove the two Peak Detection explanation lines.


## 0.17.2

- Match the height of the Peak settings and results panes and give both more vertical space.
- Increase peak plot height on desktop while keeping the stacked mobile layout compact.


## 0.17.1

- Update peak detection and comparison graphs as the prominence slider moves.
- Keep the slider interactive while graphs redraw, and coalesce rapid drag events.


## 0.17.0

- Replace the prominence number field with a 1–10 integer slider that updates peak detection automatically.
- Simplify Peak Detection settings and remove the redundant run button.


## 0.16.1

- Move the prominence-comparison legend to the right of its plot and size it to show all threshold labels.
- Remove the peak-count and complete-window summary tiles from Peak Detection.


## 0.16.0

- Remove the peak half-window setting and use a fixed ±3-second averaging window.
- Compare mean peak-triggered traces across integer prominence thresholds 1–10, highlighting the selected threshold.
- Detect peaks once and reuse the results for all thresholds to keep the comparison efficient.


## 0.15.1

- Run peak detection automatically when the Peak Detection tab is opened.
- Lay out peak plots in a compact responsive grid so typical results fit in one desktop view.


## 0.15.0

- Rework Peak Detection into a settings sidebar and a main results pane.
- Show peak detection summaries and channel plots together, including detected markers and averaged peak-triggered traces.


## 0.14.0

- Reorder the tabs to follow the analysis: Load data, Quality Control, Preprocessing, Tracking, Peak Detection, Event Detection, Perievent Analysis, Export. Rename Processing to Preprocessing and Peaks to Peak Detection.
- Move every download to the **Export** tab, with one button each for the processed recording, detected peaks, decoded events, perievent traces, and the audit log. Each button becomes available once its step has run, and its row says which step is still needed.
- Load a whole recording folder by dropping it or choosing **Browse folder**. Photometry, tracking, and events CSVs are identified by their columns. Other CSVs are skipped, and videos and other non-CSV files are never opened. CSVs are identified from their first 64 KB, and only the files used are read in full.
- Load an RWD Events.csv (TimeStamp, Name, State) with the photometry file or from the new **Event Detection** tab.
- Define how many event types are labeled, which digital input each uses, and its pulse width and tolerance. Pulses on the same input are assigned to the type with the nearest width. Pulse polarity is auto-detected per input or can be set.
- Draw decoded events as colored vertical lines on time-axis photometry plots, including Quality Control, Preprocessing, Tracking, and Peak Detection. Events in removed periods are hidden after slicing.
- Add a **Perievent Analysis** tab that aligns a chosen signal to an event type and shows the mean trace with SEM and a per-trial heatmap, with optional pre-event baseline subtraction or Z-scoring.
- Click a heatmap row or enter a trial number to view that trial's trace against the mean. The selected row is outlined on the heatmap. Other events inside the trial's window appear as vertical lines in their colors, with other occurrences of the aligned event dashed.
- Export decoded events as CSV, perievent traces as CSV, and a `DecodedEvents` column in the processed CSV. Event and perievent settings are saved in the audit JSON.
- Support recordings with several fibers or sensors. Channels are detected from `CHn-410`/`CHn-470` columns (and `CHn-560`, with 410 nm as the reference). A recording with more than one channel opens a dialog to name each channel and pick the colors of its signal and 410 nm traces. Channel 1 uses the single-channel green and blue, and channel 2 light green and light blue, by default. Names and colors are remembered for the next recording and can be changed with **Edit names and colors** on the Load data tab.
- Process every channel separately: bleaching fits, motion correction, Z-scores, and peak detection. Quality Control overlays all channels. Preprocessing, Peak Detection, and Event Detection show one plot per channel, and the mean peak kinetics of all channels are compared on one plot.
- In Perievent Analysis, plot each channel's mean ± SEM together, show the channels' trial heatmaps side by side on one color scale, and show every channel in the single-trial view.
- Zoom and pan plots that share a time axis together, since channels are recorded simultaneously. Each plot keeps its own y range, and double-clicking one resets them all. This links the per-channel plots in every tab, Quality Control's photometry and tracking plots, Preprocessing's bleaching and debleached plots, and Perievent's mean, heatmaps, and single trial.
- Name exported columns after the channels (for example `NAc_Corrected_Fluorescence_Z_25`), with a `Channel` column in the peak CSV and per-channel columns in the perievent CSV. Single-channel exports are unchanged.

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

