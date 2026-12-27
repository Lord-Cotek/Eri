# The two models

What the app carries in `app/src/main/assets/`:

| File | From | Licence | What it answers |
|---|---|---|---|
| `sorter.onnx` | [nsfwjs](https://github.com/infinitered/nsfwjs), `mobilenet_v2_mid`, © Infinite Red | MIT | drawing, hentai, neutral, porn, sexy |
| `checker.onnx` | [open_nsfw](https://github.com/yahoo/open_nsfw), `resnet_50_1by2_nsfw`, © Yahoo Inc. | BSD 2-Clause | one number, how likely |

Neither was trained or changed here. The files were converted so one small library
(ONNX Runtime) can run both on the phone, and their weights stored in 8 bits.

```bash
pip install numpy onnx onnxruntime pillow
python tfjs2onnx.py <folder with model.json and weights.bin> sorter-full.onnx
python caffe2onnx.py <a checkout of open_nsfw> checker-full.onnx
python pack.py sorter-full.onnx  ../app/src/main/assets/sorter.onnx
python pack.py checker-full.onnx ../app/src/main/assets/checker.onnx
```

Checked: the nsfwjs conversion gives TensorFlow.js's own scores to five decimals.
Packing moves a score by 0.004 on average for the first and 0.0014 for the second.

`false_alarms.py` repeats the measurement in the app's README. It puts ordinary
pictures on made-up phone screens, cuts them up as `Regions.kt` does, and scores them
with the app's own arithmetic. It
never shows a picture, and it must only ever be given ordinary ones.
