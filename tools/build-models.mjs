import fs from 'fs';
import path from 'path';

const outDir = path.join('d:/gitlab-test/Campus-Navigator/public/models');
fs.mkdirSync(outDir, { recursive: true });

function pad4(buffer, padByte = 0x00) {
  const remainder = buffer.length % 4;
  if (remainder === 0) return buffer;
  return Buffer.concat([buffer, Buffer.alloc(4 - remainder, padByte)]);
}

function pushBox(parts, x, y, z, w, h, d, materialIndex) {
  const base = parts.positions.length / 3;
  const vertices = [
    [-w / 2, 0, -d / 2],
    [w / 2, 0, -d / 2],
    [w / 2, 0, d / 2],
    [-w / 2, 0, d / 2],
    [-w / 2, h, -d / 2],
    [w / 2, h, -d / 2],
    [w / 2, h, d / 2],
    [-w / 2, h, d / 2]
  ];

  for (const [vx, vy, vz] of vertices) {
    parts.positions.push(x + vx, y + vy, z + vz);
  }

  parts.indices.push(
    base + 0, base + 1, base + 2, base + 0, base + 2, base + 3,
    base + 4, base + 6, base + 5, base + 4, base + 7, base + 6,
    base + 0, base + 4, base + 5, base + 0, base + 5, base + 1,
    base + 1, base + 5, base + 6, base + 1, base + 6, base + 2,
    base + 2, base + 6, base + 7, base + 2, base + 7, base + 3,
    base + 3, base + 7, base + 4, base + 3, base + 4, base + 0
  );

  parts.groups.push({ start: parts.indices.length - 36, count: 36, materialIndex });
}

function pushCylinder(parts, x, y, z, radius, h, materialIndex, segments = 16) {
  const base = parts.positions.length / 3;
  for (let index = 0; index < segments; index++) {
    const angle = (index / segments) * Math.PI * 2;
    const nextAngle = ((index + 1) / segments) * Math.PI * 2;
    const x0 = Math.cos(angle) * radius;
    const z0 = Math.sin(angle) * radius;
    const x1 = Math.cos(nextAngle) * radius;
    const z1 = Math.sin(nextAngle) * radius;

    parts.positions.push(x + x0, y, z + z0);
    parts.positions.push(x + x0, y + h, z + z0);

    const current = base + index * 2;
    const next = base + ((index + 1) % segments) * 2;
    parts.indices.push(current, next, current + 1, next, next + 1, current + 1);
    parts.indices.push(base + segments * 2, current + 1, next + 1);
    parts.indices.push(base + segments * 2 + 1, next, current);
  }

  parts.positions.push(x, y + h, z);
  parts.positions.push(x, y, z);
  parts.groups.push({ start: parts.indices.length - segments * 12, count: segments * 12, materialIndex });
}

function addPart(parts, spec, options) {
  pushBox(parts, options.x, options.y, options.z, options.w, options.h, options.d, options.materialIndex);
}

function composeBuilding(spec) {
  const parts = { positions: [], indices: [], groups: [] };
  addPart(parts, spec, { x: 0, y: 0, z: 0, w: spec.width * 1.1, h: spec.podiumHeight, d: spec.depth * 1.05, materialIndex: 0 });
  addPart(parts, spec, { x: 0, y: spec.podiumHeight, z: 0, w: spec.width, h: spec.mainHeight, d: spec.depth, materialIndex: 1 });

  for (const wing of spec.wings) {
    addPart(parts, spec, {
      x: wing.x,
      y: spec.podiumHeight + wing.y,
      z: wing.z,
      w: wing.w,
      h: wing.h,
      d: wing.d,
      materialIndex: wing.material === 'glass' ? 3 : 0
    });
  }

  if (spec.roof === 'pyramid') {
    addPart(parts, spec, { x: 0, y: spec.podiumHeight + spec.mainHeight, z: 0, w: spec.width * 0.88, h: spec.roofHeight, d: spec.depth * 0.88, materialIndex: 2 });
  } else if (spec.roof === 'sawtooth') {
    addPart(parts, spec, { x: 0, y: spec.podiumHeight + spec.mainHeight + spec.roofHeight * 0.12, z: 0, w: spec.width * 0.95, h: spec.roofHeight * 0.12, d: spec.depth * 0.95, materialIndex: 2 });
    addPart(parts, spec, { x: 0, y: spec.podiumHeight + spec.mainHeight + spec.roofHeight * 0.3, z: 0, w: spec.width * 0.84, h: spec.roofHeight * 0.2, d: spec.depth * 0.84, materialIndex: 2 });
  } else {
    addPart(parts, spec, { x: 0, y: spec.podiumHeight + spec.mainHeight, z: 0, w: spec.width * 0.95, h: spec.roofHeight, d: spec.depth * 0.95, materialIndex: 2 });
  }

  if (spec.entry === 'arc') {
    pushCylinder(parts, 0, spec.podiumHeight, spec.depth * 0.56, spec.width * 0.16, spec.entryHeight, 1, 18);
  } else if (spec.entry === 'tower') {
    addPart(parts, spec, { x: spec.width * 0.34, y: spec.podiumHeight, z: spec.depth * 0.05, w: spec.width * 0.18, h: spec.entryHeight, d: spec.depth * 0.22, materialIndex: 1 });
    addPart(parts, spec, { x: spec.width * 0.34, y: spec.podiumHeight + spec.entryHeight, z: spec.depth * 0.05, w: spec.width * 0.22, h: spec.roofHeight * 0.45, d: spec.depth * 0.28, materialIndex: 2 });
  } else if (spec.entry === 'canopy') {
    addPart(parts, spec, { x: 0, y: spec.podiumHeight + 0.15, z: spec.depth * 0.58, w: spec.width * 0.62, h: spec.entryHeight * 0.12, d: spec.depth * 0.16, materialIndex: 3 });
  }

  if (spec.courtyard) {
    addPart(parts, spec, { x: spec.courtyard.x, y: spec.podiumHeight + 0.05, z: spec.courtyard.z, w: spec.courtyard.w, h: spec.courtyard.h, d: spec.courtyard.d, materialIndex: 3 });
  }

  if (spec.marker) {
    addPart(parts, spec, { x: spec.marker.x, y: spec.podiumHeight + spec.mainHeight * 0.65, z: spec.marker.z, w: spec.marker.w, h: spec.marker.h, d: spec.marker.d, materialIndex: 2 });
  }

  return parts;
}

function buildGlb(parts, generatorName, materials) {
  const positions = new Float32Array(parts.positions);
  const indices = new Uint32Array(parts.indices);
  const positionBytes = Buffer.from(positions.buffer);
  const indexBytes = Buffer.from(indices.buffer);
  const binaryBuffer = pad4(Buffer.concat([positionBytes, indexBytes]), 0x00);

  const positionAccessor = {
    bufferView: 0,
    componentType: 5126,
    count: positions.length / 3,
    type: 'VEC3'
  };
  const indexAccessor = {
    bufferView: 1,
    componentType: 5125,
    count: indices.length,
    type: 'SCALAR'
  };

  const json = {
    asset: { version: '2.0', generator: generatorName },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'campus-building' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0, mode: 4 }] }],
    materials,
    buffers: [{ byteLength: binaryBuffer.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positionBytes.length, target: 34962 },
      { buffer: 0, byteOffset: positionBytes.length, byteLength: indexBytes.length, target: 34963 }
    ],
    accessors: [positionAccessor, indexAccessor]
  };

  const min = [positions[0], positions[1], positions[2]];
  const max = [positions[0], positions[1], positions[2]];
  for (let index = 3; index < positions.length; index += 3) {
    const x = positions[index];
    const y = positions[index + 1];
    const z = positions[index + 2];
    min[0] = Math.min(min[0], x);
    min[1] = Math.min(min[1], y);
    min[2] = Math.min(min[2], z);
    max[0] = Math.max(max[0], x);
    max[1] = Math.max(max[1], y);
    max[2] = Math.max(max[2], z);
  }
  json.accessors[0].min = min;
  json.accessors[0].max = max;
  json.accessors[1].min = [0];
  json.accessors[1].max = [indices.length ? Math.max(...indices) : 0];

  const jsonBuffer = pad4(Buffer.from(JSON.stringify(json)), 0x20);
  const totalLength = 12 + 8 + jsonBuffer.length + 8 + binaryBuffer.length;

  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuffer.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binaryBuffer.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);

  return Buffer.concat([header, jsonHeader, jsonBuffer, binHeader, binaryBuffer]);
}

const materials = [
  { pbrMetallicRoughness: { baseColorFactor: [0.80, 0.84, 0.88, 1], metallicFactor: 0.02, roughnessFactor: 0.95 } },
  { pbrMetallicRoughness: { baseColorFactor: [0.72, 0.79, 0.86, 1], metallicFactor: 0.02, roughnessFactor: 0.9 } },
  { pbrMetallicRoughness: { baseColorFactor: [0.60, 0.70, 0.82, 1], metallicFactor: 0.04, roughnessFactor: 0.84 } },
  { pbrMetallicRoughness: { baseColorFactor: [0.90, 0.95, 1.0, 1], metallicFactor: 0.0, roughnessFactor: 0.7 } }
];

const specs = [
  {
    file: 'campus-default.glb',
    name: 'Campus Default',
    width: 1.6,
    depth: 1.2,
    podiumHeight: 0.12,
    mainHeight: 0.74,
    roofHeight: 0.18,
    roof: 'flat',
    entry: 'canopy',
    entryHeight: 0.18,
    wings: [
      { x: -0.48, y: 0.06, z: -0.42, w: 0.52, h: 0.32, d: 0.34, material: 'base' },
      { x: 0.46, y: 0.08, z: 0.34, w: 0.42, h: 0.28, d: 0.28, material: 'glass' }
    ]
  },
  {
    file: 'main-block.glb',
    name: 'Block 1',
    width: 2.0,
    depth: 1.35,
    podiumHeight: 0.14,
    mainHeight: 1.0,
    roofHeight: 0.24,
    roof: 'pyramid',
    entry: 'tower',
    entryHeight: 0.46,
    wings: [
      { x: -0.62, y: 0.08, z: -0.4, w: 0.52, h: 0.36, d: 0.34, material: 'base' },
      { x: 0.63, y: 0.08, z: 0.42, w: 0.44, h: 0.32, d: 0.3, material: 'glass' },
      { x: 0, y: 0.08, z: -0.62, w: 0.72, h: 0.26, d: 0.24, material: 'base' }
    ],
    marker: { x: 0, z: 0, w: 0.28, h: 0.28, d: 0.28 }
  },
  {
    file: 'library-auditorium.glb',
    name: 'Block 3',
    width: 1.9,
    depth: 1.45,
    podiumHeight: 0.12,
    mainHeight: 0.9,
    roofHeight: 0.2,
    roof: 'sawtooth',
    entry: 'arc',
    entryHeight: 0.35,
    wings: [
      { x: -0.58, y: 0.07, z: 0, w: 0.44, h: 0.34, d: 0.54, material: 'base' },
      { x: 0.55, y: 0.07, z: 0.42, w: 0.4, h: 0.3, d: 0.32, material: 'glass' }
    ],
    courtyard: { x: 0, z: 0, w: 0.52, h: 0.2, d: 0.46 },
    marker: { x: -0.02, z: -0.02, w: 0.18, h: 0.52, d: 0.18 }
  },
  {
    file: 'student-center.glb',
    name: 'Block 4',
    width: 1.7,
    depth: 1.25,
    podiumHeight: 0.12,
    mainHeight: 0.84,
    roofHeight: 0.18,
    roof: 'flat',
    entry: 'canopy',
    entryHeight: 0.2,
    wings: [
      { x: -0.5, y: 0.08, z: 0.4, w: 0.44, h: 0.3, d: 0.28, material: 'glass' },
      { x: 0.52, y: 0.08, z: -0.36, w: 0.48, h: 0.34, d: 0.28, material: 'base' }
    ],
    marker: { x: 0.48, z: 0.02, w: 0.2, h: 0.22, d: 0.2 }
  },
  {
    file: 'innovation-hub.glb',
    name: 'Block 5',
    width: 1.8,
    depth: 1.2,
    podiumHeight: 0.12,
    mainHeight: 0.82,
    roofHeight: 0.18,
    roof: 'flat',
    entry: 'tower',
    entryHeight: 0.32,
    wings: [
      { x: -0.56, y: 0.08, z: 0.34, w: 0.42, h: 0.28, d: 0.3, material: 'glass' },
      { x: 0.58, y: 0.08, z: -0.32, w: 0.42, h: 0.34, d: 0.34, material: 'base' },
      { x: 0, y: 0.08, z: -0.58, w: 0.54, h: 0.22, d: 0.22, material: 'glass' }
    ],
    marker: { x: -0.02, z: 0.02, w: 0.42, h: 0.18, d: 0.42 }
  },
  {
    file: 'engineering-block.glb',
    name: 'Block 6',
    width: 1.95,
    depth: 1.45,
    podiumHeight: 0.14,
    mainHeight: 0.96,
    roofHeight: 0.2,
    roof: 'sawtooth',
    entry: 'arc',
    entryHeight: 0.36,
    wings: [
      { x: -0.62, y: 0.08, z: -0.42, w: 0.5, h: 0.34, d: 0.34, material: 'base' },
      { x: 0.58, y: 0.08, z: 0.36, w: 0.44, h: 0.32, d: 0.3, material: 'glass' },
      { x: 0, y: 0.08, z: 0.62, w: 0.52, h: 0.22, d: 0.22, material: 'base' }
    ],
    marker: { x: 0.42, z: -0.04, w: 0.24, h: 0.52, d: 0.24 }
  },
  {
    file: 'open-auditorium.glb',
    name: 'Open Auditorium',
    width: 2.25,
    depth: 1.0,
    podiumHeight: 0.1,
    mainHeight: 0.62,
    roofHeight: 0.16,
    roof: 'flat',
    entry: 'arc',
    entryHeight: 0.42,
    wings: [
      { x: -0.7, y: 0.06, z: 0.18, w: 0.56, h: 0.22, d: 0.26, material: 'glass' },
      { x: 0.68, y: 0.06, z: -0.2, w: 0.56, h: 0.22, d: 0.26, material: 'glass' }
    ],
    marker: { x: 0, z: 0, w: 0.74, h: 0.1, d: 0.18 }
  }
];

for (const spec of specs) {
  const parts = composeBuilding(spec);
  const glb = buildGlb(parts, 'Campus Navigator GLB writer', materials);
  fs.writeFileSync(path.join(outDir, spec.file), glb);
  console.log(`wrote ${spec.file} (${glb.length} bytes)`);
}
