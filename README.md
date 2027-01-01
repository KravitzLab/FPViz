# FPViz — Fiber Photometry Visualization

**[Launch FPViz →](https://kravitzlab.github.io/FPViz/)**

Free, open-source software for exploring and analyzing fiber photometry recordings. FPViz works entirely in your browser: no coding, installation or account required.

Developed by the Kravitz Lab at Washington University in St. Louis.

## Try it in three steps

1. **[Open FPViz](https://kravitzlab.github.io/FPViz/)** and click **Load sample data**. Eight real example recordings are included, so you can explore without having data of your own.
2. **Open Slice Data.** Compare QC scores before and after slicing, and click a shield to view its score components, review flags and corrected trace. Keep event windows or review exclusions. Configure the processing steps on Load data; they apply automatically when you load recordings. Save or load a reusable JSON processing preset, and try [FPX](https://kravitzlab.github.io/FPX/) to compare processing approaches. In a batch, apply common slicing rules to all recordings or select individual recordings.
3. **Explore your data.** Use Peak Detection to find transients, or Perievent Analysis to see the average response around an event.

When you are ready, drop in your own recording, a folder of recordings or a ZIP. For help at any point, choose **Settings → Help** or press **?**.

## From raw fluorescence to biological responses

```mermaid
flowchart LR
    A["Load data<br/>Signal + reference"] --> B["Quality control<br/>Review artifacts"]
    B --> C["Preprocessing<br/>Correct + normalize"]
    C --> D["Peak detection<br/>Spontaneous activity"]
    C --> E["Perievent analysis<br/>Event responses"]
    D --> F["Export results"]
    E --> F
    classDef input fill:#dce9f5,stroke:#537ea5,color:#172e44
    classDef qc fill:#fdebd2,stroke:#be9553,color:#604319
    classDef process fill:#d5eee6,stroke:#34987d,color:#173b34
    classDef output fill:#eee5f8,stroke:#9172b5,color:#35284a
    class A input
    class B qc
    class C process
    class D,E,F output
```

| What would you like to do? | Where to go |
| --- | --- |
| Check recording quality and review possible artifacts | **Quality Control** |
| Correct photobleaching and estimate motion-related fluorescence using the reference channel | **Preprocessing** |
| Calculate Z-scores and adjust frequency filtering | **Preprocessing** |
| Find spontaneous peaks and compare their average shape | **Peak Detection** |
| Calibrate position tracking and estimate speed | **Tracking** |
| Label TTL pulses, movement and behavioral events | **Event Detection** |
| Plot average responses around events and inspect individual trials | **Perievent Analysis** |
| Save processed recordings, plots and analysis settings | **Export** |

By default, FPViz subtracts slow bleaching drift, estimates motion-related fluorescence using a linear reference fit, Z-scores the corrected signal relative to its quieter values, and applies a fixed 2 Hz low-pass filter when supported by the sampling rate. You can inspect every processing step and change settings.

Want to see how other preprocessing methods compare on the same data? Try the companion app **[FPX — Fiber Photometry Explorer](https://kravitzlab.github.io/FPX/)**.

## Understand recording quality

<a name="peak-qc-v0440"></a>

**FPViz QC** is a 0–100 score of the processed signal:

| Component | Points | What it rewards |
| --- | ---: | --- |
| Peak quality | 70 | Positive-going peaks that stand out from negative fluctuations and quiet noise, with a modest transient-shape contribution. |
| Residual reference overlap | 30 | Low remaining correlation between the processed signal and the reference. |

Separate review flags identify high-frequency noise or at least four independent large, sharp artifact episodes. They do not deduct points or automatically remove samples. Use the quality plots to understand what contributes to a score. In the QC tab, click **How QC is calculated** or a metric's **?** for illustrated formulas, worked examples and links to the underlying math.

**A low score is not necessarily a failed recording, and a high score does not prove a biological response is real.** Quiet or negative-going signals can score poorly. Review the traces, recording context and comparison groups before setting exclusion rules. [Read the QC calculation and calibration details](METHODS.md#peak-qc-v0440).

## Work with a single recording or an entire experiment

Load several recordings together to compare the same metrics and settings across your dataset. Sort by QC, inspect individual traces, and export a summary CSV or a ZIP of results.

**Download Report** creates a shareable QC PDF with the same 20 Z scale bar on every trace. Click a flagged score box to see why the recording was flagged, then return to the overview.

## What files do I need?

- RWD photometry CSV files, optionally with matching `Track.csv` and `Events.csv`.
- Generic CSV files with `Time` (seconds), `Fluorescence` and `Isosbestic` columns.
- Optional position data in `X_position` and `Y_position` columns.
- Multiple optical channels, folder trees and ZIPs are supported.

Keep matching files together in the same recording folder. See the [detailed file format and import guide](GUIDE.md#csvs-with-named-signal-and-reference-columns).

## Your data stays yours

Recording files and analysis results stay on your device. FPViz's optional aggregate usage reporting can be disabled under **Settings → Usage tracking**; it does not collect your experimental data, filenames or results. Save your exports before refreshing the page.

## Learn more

- [Detailed user guide](GUIDE.md) — file formats, batch processing, tracking, event rules and exports.
- [Methods and validation](METHODS.md) — processing algorithms, the QC formula, review thresholds and benchmark limitations.
- [Report a bug or suggest a feature](https://github.com/KravitzLab/FPViz/issues).

FPViz is released under the [GNU GPL v3 license](LICENSE).
