"""Builds the browser model files used by AutismVision v2.

  python build_models.py <folder with vgg16.h5, vgg19.h5, hhgus.h5> <output folder>

vgg16.onnx / vgg19.onnx
    ImageNet convolution layers with weights stored as int8 (about 4x smaller).
face-classifier.onnx
    Graph only. It contains NO weights: each tensor points at a byte range in the
    author's original .h5 file, which the browser downloads from the author's repo.
"""
import json, os, sys
import h5py, numpy as np, onnx
from onnx import TensorProto as T, helper as H, numpy_helper as N

SRC, OUT = sys.argv[1], sys.argv[2]
OPSET = [H.make_opsetid("", 13)]


def save(nodes, inputs, outputs, inits, name):
    g = H.make_graph(nodes, name, inputs, outputs, inits)
    m = H.make_model(g, opset_imports=OPSET, ir_version=8, producer_name="autismvision-v2")
    path = os.path.join(OUT, name + ".onnx")
    with open(path, "wb") as f:
        f.write(m.SerializeToString())
    print(f"{path}  {os.path.getsize(path) / 1e6:.2f} MB")


def find(h, layer, kind):
    hit = []
    h.visititems(lambda n, o: hit.append(o) if isinstance(o, h5py.Dataset)
                 and layer in n.split("/") and kind in n.split("/")[-1] else None)
    assert len(hit) == 1, (layer, kind, hit)
    return hit[0]


def vgg(name, convs):
    h = h5py.File(os.path.join(SRC, name + ".h5"), "r")
    nodes, inits, outs, x = [], [], [], "input"
    for b, n in enumerate(convs, 1):
        for c in range(1, n + 1):
            l = f"block{b}_conv{c}"
            grp = h[l]
            arrs = [grp[k][()] for k in grp]
            w = next(a for a in arrs if a.ndim == 4).transpose(3, 2, 0, 1)
            bias = next(a for a in arrs if a.ndim == 1)
            scale = np.maximum(np.abs(w).max(axis=(1, 2, 3)) / 127, 1e-12).astype(np.float32)
            q = np.clip(np.round(w / scale[:, None, None, None]), -127, 127).astype(np.int8)
            inits += [N.from_array(q, l + "_q"), N.from_array(scale, l + "_s"),
                      N.from_array(np.zeros(len(scale), np.int8), l + "_z"),
                      N.from_array(bias.astype(np.float32), l + "_b")]
            nodes += [H.make_node("DequantizeLinear", [l + "_q", l + "_s", l + "_z"], [l + "_w"], axis=0),
                      H.make_node("Conv", [x, l + "_w", l + "_b"], [l + "_c"],
                                  kernel_shape=[3, 3], pads=[1, 1, 1, 1]),
                      H.make_node("Relu", [l + "_c"], [f"block{b}" if c == n else l])]
            x = f"block{b}" if c == n else l
        outs.append(H.make_tensor_value_info(x, T.FLOAT, None))
        if b < len(convs):
            nodes.append(H.make_node("MaxPool", [x], [x + "_p"], kernel_shape=[2, 2], strides=[2, 2]))
            x += "_p"
    save(nodes, [H.make_tensor_value_info("input", T.FLOAT, [1, 3, 224, 224])], outs, inits, name)


def face():
    h = h5py.File(os.path.join(SRC, "hhgus.h5"), "r")
    cfg = h.attrs["model_config"]
    layers = json.loads(cfg.decode() if isinstance(cfg, bytes) else cfg)["config"]["layers"]
    root = h["model_weights"]
    nodes, inits = [], []

    def ext(layer, kind):
        d = find(root[layer], layer, kind)
        assert d.chunks is None and d.dtype == np.float32
        name = f"{layer}_{kind}"
        t = onnx.TensorProto(name=name, data_type=T.FLOAT, dims=d.shape)
        t.data_location = onnx.TensorProto.EXTERNAL
        for k, v in (("location", "face.h5"), ("offset", d.id.get_offset()),
                     ("length", d.id.get_storage_size())):
            e = t.external_data.add(); e.key, e.value = k, str(v)
        inits.append(t)
        return name

    def perm(n, p):
        nodes.append(H.make_node("Transpose", [n], [n + "_t"], perm=p))
        return n + "_t"

    x, pad, skip = "input", None, "input_1"
    for l in layers:
        k, c, n = l["class_name"], l["config"], l["config"]["name"]
        if k == "InputLayer":
            continue
        if k == "Dropout":  # inactive at inference
            skip = n; continue
        src = l["inbound_nodes"][0][0][0]
        assert src in (x, "input_1") or src == skip, (n, src, x)
        if k == "ZeroPadding2D":
            (t, b), (le, r) = c["padding"]; pad = [t, le, b, r]; skip = n; continue
        if k in ("Conv2D", "DepthwiseConv2D"):
            dw = k == "DepthwiseConv2D"
            assert not c["use_bias"]
            w = perm(ext(n, "depthwise_kernel" if dw else "kernel"), [2, 3, 0, 1] if dw else [3, 2, 0, 1])
            ks, st = c["kernel_size"], c["strides"]
            if c["padding"] == "same":
                assert st == [1, 1]; p = [ks[0] // 2, ks[1] // 2] * 2
            else:
                p = pad or [0] * 4
            a = dict(kernel_shape=ks, strides=st, pads=p)
            if dw:
                a["group"] = root[n][n]["depthwise_kernel:0"].shape[2]
            nodes.append(H.make_node("Conv", [x, w], [n], **a)); pad = None
        elif k == "BatchNormalization":
            nodes.append(H.make_node("BatchNormalization",
                [x, ext(n, "gamma"), ext(n, "beta"), ext(n, "moving_mean"), ext(n, "moving_variance")],
                [n], epsilon=c["epsilon"]))
        elif k == "ReLU":
            if not any(i.name == "six" for i in inits):
                inits.extend([N.from_array(np.float32(0), "zero"), N.from_array(np.float32(6), "six")])
            assert c["max_value"] == 6.0
            nodes.append(H.make_node("Clip", [x, "zero", "six"], [n]))
        elif k == "GlobalAveragePooling2D":
            nodes += [H.make_node("GlobalAveragePool", [x], [n + "_g"]),
                      H.make_node("Flatten", [n + "_g"], [n])]
        elif k == "Dense":
            act = {"relu": "Relu", "softmax": "Softmax"}[c["activation"]]
            nodes += [H.make_node("Gemm", [x, ext(n, "kernel"), ext(n, "bias")], [n + "_d"]),
                      H.make_node(act, [n + "_d"], [n])]
        else:
            raise SystemExit("unsupported layer " + k)
        x = skip = n
    save(nodes, [H.make_tensor_value_info("input", T.FLOAT, [1, 3, 224, 224])],
         [H.make_tensor_value_info(x, T.FLOAT, [1, 2])], inits, "face-classifier")


if __name__ == "__main__":
    vgg("vgg16", [2, 2, 3, 3, 3])
    vgg("vgg19", [2, 2, 4, 4, 4])
    face()
