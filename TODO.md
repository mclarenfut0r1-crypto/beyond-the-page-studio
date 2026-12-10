# Beyond the Page · Five portrait studies

- [x] Five distinct, selectable effects: Christmas code in green/red/gold, colored dots on a dark field, black/yellow concentric op art, studded colored toy bricks, and blue/cyan square pixels. Only the first has holiday or code motifs. Its original code tree is available as an optional scene.
- [x] Show the same clear male portrait behind the draggable demo lens. In camera mode, sample the live person instead. Render patterns from the source colors or luminance, limit the effect to the frame, and leave the surrounding picture unfiltered. Keep a separate Original detail setting for each lens.
- [x] Let the two hands’ thumb and index tips define the four corners. Show local fingertip feedback, reduce flicker during brief partial misses, and clear the effect when hands leave. Fall back to a manual frame when tracking cannot load.
- [x] Support optional calibration of the user’s natural framing pose. Measure finger spacing relative to the palm for this camera session only. Explain the difference between missing fingertips and a rejected pose. Do not upload video or store a hand profile.
- [x] Request video only when the user starts the camera; provide Stop, permission guidance, interruption recovery and local PNG export.
- [x] Explain each style and how it renders the portrait in English, alongside the Chinese controls and instructions.
- [x] Assess an independent tracking alternative, release evidence and browser deployment constraints in TRACKING.md. Do not infer model accuracy from library release dates.

## 暖灰实体控制台 UI

- [x] 按参考图重做界面：暖灰色面板、左上高光与右下阴影、凸起按钮、凹槽滑杆、蓝色状态反馈；保留五款滤镜、摄像头、手势校准、拖动、键盘操作、PNG 导出等全部原有功能。

## English interface

- [x] Use English throughout the console, all five lenses, guide, canvas artwork, camera states, errors, accessible labels and page metadata. Replace bilingual pairs with one natural English label and preserve the current design and behavior.
