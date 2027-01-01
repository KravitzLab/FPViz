# FPViz methods and validation

[Launch FPViz](https://kravitzlab.github.io/FPViz/) · [Back to README](README.md) · [Detailed user guide](GUIDE.md)

FPViz is a research tool rather than a universal standard for all photometry sensors and experimental designs. The following describes the current fixed processing and score protocol, including its calibration and limitations. Earlier versions are retained in the validation history below.

## Slice Data (v0.45.6)

Raw TTL onsets from Events.csv (or the existing embedded fallback) define optional retained windows, 60 s before and after each onset by default. Overlapping windows are merged, clipped to acquisition bounds, and may be further limited by explicitly excluded periods. The Full and Slice QC scores use the actual processed data. Each staged Slice Data badge independently refits its proposed selection; applying a slice repeats processing on the retained raw fluorescence and reference at their original elapsed-time coordinates. Linear or LOWESS reference correction and quiet-period scaling use retained data only. The filters and peak/event analysis retain run boundaries. Do not interpolate across gaps or fit separate arbitrary bleaching curves to short event windows.

The overall 70/30 QC score duration-weights the unrounded component points of independently scored continuous retained runs. Runs shorter than 60 seconds (existing scorer tolerance: 59.5 s) or otherwise ineligible are not assigned a zero or included in the weighted mean; scored duration and sample coverage are displayed, and estimates under three minutes are provisional. Reference overlap is the duration-weighted absolute per-run correlation when multiple runs contribute; signed correlations cannot cancel across runs. Peak/reference mini-plots illustrate the longest scored run. This aggregation is new and has not been independently validated on event-selected datasets. Optional automatic QC rejection scores the independently refitted trimmed recording once in two-minute windows (adjustable, default threshold strictly below 60). Any scored channel below the cutoff excludes that window for all channels. Unscored windows are retained, and scores are not iteratively optimized. Manual intervals and event windows further restrict that selection. QC changes can arise from real biological activity or selection itself; automatic rejection is off by default. Prespecify event windows and exclusion criteria where possible.

## Preprocessing

The standard pipeline independently fits a double-exponential bleaching curve to the fluorescence and isosbestic reference, subtracts the fitted bleaching curves, fits the reference to the debleached fluorescence using ordinary least squares (OLS), subtracts that fitted reference, and computes a Z-score relative to baseline variation. By default the mean and standard deviation of the lowest 25% of values in the chosen baseline window define the normalization. Users can adjust the fit and baseline windows and choose the full corrected trace for normalization. LOWESS reference correction is an optional alternative with a fixed 0.4 span; inspect whether peaks shrink and report the method used.

The Fast exponential solver (default) initializes the bounded fit from up to 2,048 sample-bin means and refines the model on every original sample in the chosen fit window. Short, late-start or poorly constrained fits may use the Legacy solver automatically; a Legacy option reproduces the older algorithm. The audit records the selected and actual method. Fits are extrapolated across retained samples.

For fit windows of at least 8,000 samples, FPViz may start fitting each fiber's channels in up to four local browser workers while the raw preview loads. The last eight fit windows are cached when their exact retained sample range matches. Changes to the retained samples invalidate dependent processing; Undo can restore matching cached fits.

Processing is performed in JavaScript in the browser. Interactive plots use Plotly. Recording content stays local.

## Fixed filtering and reproducible QC

New browser recordings default to a fixed **2 Hz zero-phase low-pass** (second-order Butterworth section applied forward and backward after Z-scoring, separately in each uninterrupted retained segment). There is no high-pass by default and no adaptive/UV-dependent smoothing. Original corrected Z-score columns remain intact. Peak detection and Z-scored perievent analysis use the selected filtered columns. The Preprocessing frequency-filtering view compares original and filtered traces; users can choose another *fixed* cutoff or turn filtering off for a prespecified analysis. Peak QC uses the final processed trace and its remaining noise, expressed in corrected fluorescence units (AU) before affine baseline normalization; QC waveform amplitudes and quiet-pair noise are shown in AU, while the analysis preview is in Z-score units. If 2 Hz is at or above Nyquist or median interval jitter exceeds 2%, the default is unavailable and analysis is unfiltered with an explicit note; segments with fewer than 12 samples pass through unchanged. Audit JSON and batch summary report the selected cutoffs, photometry-filter mode and any fallback reason. Older adaptive requests are rejected as retired and do not enable smoothing. Old adaptive cleanup/cutoff columns are removed from the summary; local-noise diagnostic columns are now labeled `Local_noise_*` / `Local_noisy_fraction`.

### Why a fixed filter and one score?

A fixed 2 Hz low-pass provides reproducible analysis without adaptive tuning. Fast sensors or a prespecified experimental analysis may require a different cutoff. Earlier comparisons of conventional filters, adaptive smoothing, spectral suppression and kinetic inversion did not establish a universally superior method. For example, 2 Hz preserved average cue responses well in the tested Tuna et al. (2025) and Jeong et al. (2022) recordings, but attenuated some fast observed extrema. Keep the unfiltered corrected trace and report the chosen filter. Source studies: [Tuna et al.](https://doi.org/10.1038/s42003-025-08580-0), [Jeong et al.](https://doi.org/10.1126/science.abq6740).

## Peak QC (v0.44.0)

A single 0–100 score describes the **processed signal**, not raw acquisition cleanliness. FPViz and FPX use the same fixed scorer (`peak-quality-workflow-70-30-v1`). Higher is better.

| Component | Points | What it measures |
| --- | ---: | --- |
| Peak quality | 70 | Positive excursions exceeding equally ranked negative excursions, relative to quiet-pair noise remaining after processing. A modest fast-rise/slow-decay shape bonus favors biological-looking transients. |
| Residual reference overlap | 30 | Absolute Pearson correlation between the processed signal and the original reference after 30 s detrending. |

**Calculation:** Resample both signals to 5 Hz with an anti-aliasing filter. Rank positive and negative excursions by local height (limited by prominence and 3 s flank medians); take the median of the top 10 per 180 s, at least five, zero-padded. Quiet-pair noise is 1.4826 × MAD of central differences / √2, selected by the quietest quarter of flanking differences four intervals apart. Peak points are 70 × clamp(positive excess / (6 × noise)) × (0.8 + 0.2 × shape), where shape is clamped log(median half-height decay/rise) / log(1.2) with at least five timed peaks, otherwise zero. Reference points are 30 × clamp((0.85 − |r|) / 0.8). Clamp limits values to 0–1. Constant positive affine normalization does not change the score.

**Interpretation:** The score requires at least 60 s of continuous paired data, scores eligible retained runs separately and duration-weights their points; runs under 3 min are provisional. Five-minute trend points score continuous blocks. There are no automatic point deductions or caps. Quiet, inhibited, negative-going or unusually fast biology can score poorly; artifacts that mimic biology can score well. Regression can remove reference correlation without preserving every biological event. Do not exclude recordings solely by QC.

### Suggested review (not scored)

| Flag | Fixed threshold |
| --- | --- |
| High-frequency noise | Raw detrended Welch power at or above 2 Hz ≥ min(0.40, (2/3) × (1 − 4 / sampling rate)); 13.3% at 5 Hz, 40% at ≥10 Hz |
| Possible sharp artifacts | At least two separate episodes of reversing adjacent slopes both ≥12 robust difference SD on the 5 Hz resampled raw signal; merge candidates within 2 s |
| Strong local signal/reference coupling | 90th percentile of maximum absolute lagged correlation ≥0.85 in overlapping 10 s windows, 5 s stride, lags ±0.6 s, with at least two separate above-threshold coupling periods; merge touching or overlapping windows |

Raw power spectrum, strongest local timestamps, and existing clipping, flat-channel and timestamp warnings assist inspection. Flags do not alter data, reduce the score, or automatically reject recordings. A genuinely invalid or missing channel may be unscorable.

**Benchmark:** 87 three-minute real windows from 12 datasets, 2,088 controlled artifact injections, 0.5–4× original processed robust SD. Relative to the old 50/30/20 score, the 70/30 score nearly doubled the median score loss at 4× white noise, slow noise and mismatched motion; successfully corrected matched motion caused almost no change. Correlation with residual distortion improved from 0.35 to 0.41 (Spearman, excluding biological-looking injections), while original recording rankings were preserved (ρ=0.98). Before the repeated-episode requirement (v0.44.8), at 4×, the three flags detected 95% of white noise, 100% of glitches, and 100% of matched/mismatched motion. At least one flag appeared in 28% of unmodified windows, which were not verified artifact-free. At 5 Hz (same 87 windows anti-aliased and resampled before injection), the bandwidth-adjusted threshold detected 93% of strong white noise and flagged 5% of unmodified windows. This is calibration rather than independent validation, and does not establish sensor-specific or animal-level biological ground truth.

### Inspecting the corrected trace

Each QC report includes the final Z-score after bleaching and motion correction, using the baseline percentile and active filter from Preprocessing. Opening QC first previews this calculation without changing processing state. The two channels share the visible time range. Choose 1m, 5m, 15m, 30m, 1h or All. The default is five minutes. Step with the arrows, drag the overview to scroll, drag across the trace to zoom, or double-click to show everything. Hover to read a sample. Amber shading shows possible artifacts. Gaps and cuts break the line. Dense views preserve the lowest and highest samples per screen column. Zooming leaves scores unchanged.

### Reading the plots

- **Peak quality (70 points):** median scored positive peaks and negative dips, aligned at their extrema. The gray band is ±1 processed quiet-pair noise SD, not a confidence interval.
- **Residual reference overlap (30 points):** sampled detrended processed-signal versus original-reference pairs. All retained pairs determine Pearson r.
- **Raw high-frequency power (review only):** the spectrum is plotted in dB/Hz with a logarithmic 0.1–5 Hz frequency axis. The red band marks frequencies at or above 2 Hz; the reported fraction uses all measured linear power, including frequencies outside the display. This diagnostic does not earn or deduct points.
- **Additional diagnostics:** historical peak/dip prominence, local noise, kinetics and before-correction reference relationships remain descriptive. They are not inputs to the current score.

### Reviewing possible artifacts

In **Quality Control**, select a suggested time to see that channel’s original fluorescence and reference together. Check intervals in one or more reports, then choose **Apply exclusions & rescore**. All channels share a timeline, so this removes the checked intervals from every channel and resets downstream processing. Compare each channel’s previous and new scores, use **Undo**, or adjust the intervals in **Quality Control**. The audit JSON records the selected times and the channel that prompted each cut.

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
