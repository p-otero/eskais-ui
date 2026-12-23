// Spec: writes registry/ui/dj-booth-voice-weights.ts from the voice model beside this script: shadcn copies a registry
// file as text, so the booth ships the network's weights in base64, in the order `readVoiceNet` takes them. Run it
// after the model changes; test/dj-booth-voice-weights.test.ts checks the two agree.
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

const folder = new URL("./", import.meta.url)

// Spec: a protobuf message as its fields: each number with a varint as a BigInt, bytes, or a 32-bit float.
function protobufFields(bytes) {
  const fields = []
  let at = 0
  const varint = () => {
    let value = 0n
    for (let shift = 0n; ; shift += 7n) {
      const byte = bytes[at++]
      value |= BigInt(byte & 127) << shift
      if (byte < 128) return value
    }
  }
  while (at < bytes.length) {
    const key = Number(varint())
    const wire = key & 7
    if (wire === 0) fields.push([key >> 3, varint()])
    else if (wire === 2) {
      const length = Number(varint())
      fields.push([key >> 3, bytes.subarray(at, at + length)])
      at += length
    } else if (wire === 5) {
      fields.push([key >> 3, bytes.readFloatLE(at)])
      at += 4
    } else throw new Error(`The model has a field of wire type ${String(wire)}, which this script doesn't read`)
  }
  return fields
}

const textOf = (bytes) => bytes.toString("utf8")
const all = (fields, number) => fields.filter(([field]) => field === number).map(([, value]) => value)

// Spec: the field numbers of onnx.proto's ModelProto, GraphProto, NodeProto and TensorProto.
function readOnnx(bytes) {
  const [graph] = all(protobufFields(bytes), 7)
  const fields = protobufFields(graph)
  const nodes = all(fields, 1).map((node) => {
    const parts = protobufFields(node)
    return { op: textOf(all(parts, 4)[0]), inputs: all(parts, 1).map(textOf), output: textOf(all(parts, 2)[0]) }
  })
  const tensors = new Map(
    all(fields, 5).map((tensor) => {
      const parts = protobufFields(tensor)
      return [textOf(all(parts, 8)[0]), { dims: all(parts, 1).map(Number), data: all(parts, 9)[0] }]
    }),
  )
  return { nodes, tensors }
}

function transposed(cells, rows) {
  const columns = cells.length / rows
  return Buffer.from(Array.from(cells, (_, at) => cells[(at % rows) * columns + Math.floor(at / rows)]))
}

function layersInOrder({ nodes, tensors }) {
  const quantized = new Map(nodes.filter((node) => node.op === "DequantizeLinear").map((node) => [node.output, node]))
  return nodes
    .filter((node) => ["Conv", "Gemm", "MatMul"].includes(node.op))
    .map((node) => {
      const [cellsName, scalesName, zeroName] = quantized.get(node.inputs[1]).inputs
      if (zeroName && tensors.get(zeroName).data.some((byte) => byte !== 0)) throw new Error("A zero point isn't 0")
      const { data, dims } = tensors.get(cellsName)
      // Spec: PyTorch exports a dense layer over a sequence as MatMul, a row per input, and an Add with its bias.
      const added = node.op === "MatMul" ? nodes.find((next) => next.inputs.includes(node.output)) : node
      const biasName = added.inputs.findLast((name) => tensors.has(name))
      return {
        scales: tensors.get(scalesName).data,
        bias: tensors.get(biasName).data,
        cells: node.op === "MatMul" ? transposed(data, dims[0]) : data,
      }
    })
}

/** The file `readVoiceNet` reads: how many floats follow, then every scale and bias, then every weight. */
function weightsOf(onnx) {
  const layers = layersInOrder(readOnnx(onnx))
  const floats = Buffer.concat(layers.flatMap(({ scales, bias }) => [scales, bias]))
  const count = Buffer.alloc(4)
  count.writeUInt32LE(floats.length / 4)
  return Buffer.concat([count, floats, ...layers.map((layer) => layer.cells)])
}

function main() {
  const name = readdirSync(folder).find((file) => file.endsWith(".onnx"))
  if (!name) throw new Error("No .onnx model beside tooling/dj-booth-voice/weights.mjs")
  const weights = weightsOf(readFileSync(new URL(name, folder)))
  const license = readFileSync(new URL("LICENSE", folder), "utf8").trim().split(/\r?\n/)
  // Spec: a `/*!` comment, which bundlers keep, and below the data, as `shadcn add` drops a file's leading comment.
  const notice = [
    "/*!",
    " * License: the voice model above is EfficientAT's mn04_as (https://github.com/fschmid56/EfficientAT), cut to 21",
    " * classes and stored as int8, under its licence:",
    " *",
    ...license.map((line) => ` * ${line}`.trimEnd()),
    " */",
  ]
  const out = new URL("../../registry/ui/dj-booth-voice-weights.ts", import.meta.url)
  writeFileSync(
    out,
    [
      `// Spec: the voice model's weights (${String(weights.length)} bytes) in base64, generated from ${name} by`,
      "// tooling/dj-booth-voice/weights.mjs. The booth imports them only while it listens for voices.",
      `const voiceWeightsBase64 = "${weights.toString("base64")}"`,
      "",
      ...notice,
      "export { voiceWeightsBase64 }",
      "",
    ].join("\n"),
  )
  console.log(`Wrote ${out.pathname} from ${name} (${String(weights.length)} bytes)`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main()

export { weightsOf }
