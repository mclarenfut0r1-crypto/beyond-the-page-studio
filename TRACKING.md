# Gesture input

Use local MediaPipe landmarks for the live web interaction. The full library’s [v1.2.3 release](https://github.com/google-ai-edge/mediapipe/releases/tag/v1.2.3) was published on 2026-11-11. This is not evidence that the hand weights changed or that a new software version improves tip localization. The existing web package remains independently pinned in package.json.

[Google’s task guide](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker) documents image and video input, hand presence and tracking thresholds, and 21 landmarks on each detected hand. Thumb and index tips are landmarks 4 and 8. This site calibrates the gesture interpreter with locally measured palm-relative finger spacing; it does not fine-tune or identify the user. Camera frames and numeric calibration stay on the device. Stopping the camera clears the session.

[WiLoR](https://rolpotamias.github.io/WiLoR/) is an independent alternative for multi-hand 3D reconstruction (CVPR 2025). Its [official implementation](https://github.com/rolpotamias/WiLoR) documents PyTorch/CUDA and MANO model requirements, not a drop-in browser webcam SDK. No fingertip accuracy comparison on this user's device has been performed. Supporting an optional personal gesture baseline is a better first change for this site's four-point 2D interaction.
