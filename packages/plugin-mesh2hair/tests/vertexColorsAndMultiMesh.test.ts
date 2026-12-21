// Run with `bun test` or `node --test` from the workspace root.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  Mesh2HairPipeline,
  createDefaultPipelineConfig,
  extractIntermediateSurface,
  linearToSrgbChannel,
  solveSurfaceFlowField,
} from '../src/mesh2hair';

function makeColoredSphere(
  radius: number,
  colorFn: (pos: THREE.Vector3) => [number, number, number],
  options: { omitNormals?: boolean; omitUVs?: boolean; itemSize?: 3 | 4 } = {}
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 18, 14);
  if (options.omitNormals) geo.deleteAttribute('normal');
  if (options.omitUVs) geo.deleteAttribute('uv');
  const pos = geo.getAttribute('position');
  const itemSize = options.itemSize ?? 3;
  const cols = new Float32Array(pos.count * itemSize);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const [r, g, b] = colorFn(v);
    cols[i * itemSize] = r;
    cols[i * itemSize + 1] = g;
    cols[i * itemSize + 2] = b;
    if (itemSize === 4) cols[i * itemSize + 3] = 1;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, itemSize));
  return geo;
}

function makeSolidDataTexture(
  r: number,
  g: number,
  b: number
): THREE.DataTexture {
  const data = new Uint8Array(16 * 16 * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, 16, 16);
  tex.needsUpdate = true;
  return tex;
}

test('auto-detects vertex colors (no UV, no texture) for chroma-key & hair pigment', () => {
  const geo = makeColoredSphere(
    0.5,
    (v) => (v.y > 0.12 ? [0.18, 0.09, 0.05] : [0.02, 0.9, 0.02]),
    { omitUVs: true, itemSize: 4 }
  );
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
  });
  const mesh = new THREE.Mesh(geo, mat);

  const root = new THREE.Group();
  root.add(mesh);

  const inter = extractIntermediateSurface(root, 'houdini_bust.glb', 1.8);
  equal(inter.hasVertexColors, true);
  equal(inter.hasTextureMaps, false);

  const surface = solveSurfaceFlowField(inter);
  equal(surface.hasChromaKeyMask, true);

  let greenTris = 0;
  let hairTris = 0;
  for (const s of surface.samples) {
    // Sphere radius 0.5 normalized to height 1.8 puts local y=0.12 boundary at world y=1.116;
    // check triangles strictly above/below the boundary band (1-ring straddling triangles carry a green corner).
    if (s.py > 1.35) {
      hairTris++;
      ok(s.greenScore < 0.08, `Expected low greenScore on hair, got ${s.greenScore}`);
      ok(s.cr > s.cg, `Expected warm brown hair (r > g), got (${s.cr}, ${s.cg}, ${s.cb})`);
    } else if (s.py < 0.85) {
      greenTris++;
      ok(s.greenScore > 0.4, `Expected high greenScore on green skin, got ${s.greenScore}`);
    }
  }
  ok(greenTris > 20 && hairTris > 20);
});

test('preferVertexColors overrides leftover material texture map', () => {
  // Texture is solid red (no green anywhere), vertex colors have green lower half + brown top
  const dummyTex = makeSolidDataTexture(200, 40, 40);
  const geo = makeColoredSphere(0.5, (v) =>
    v.y > 0.1 ? [0.18, 0.09, 0.05] : [0.02, 0.9, 0.02]
  );
  const mat = new THREE.MeshStandardMaterial({ map: dummyTex });
  const root = new THREE.Group();
  root.add(new THREE.Mesh(geo, mat));

  const texOnly = solveSurfaceFlowField(
    extractIntermediateSurface(root, 'textured.glb', 1.8, {
      preferVertexColors: false,
    })
  );
  equal(texOnly.hasChromaKeyMask, false);
  equal(texOnly.hasTextureMaps, true);
  equal(texOnly.hasVertexColors, true);

  const forcedVc = solveSurfaceFlowField(
    extractIntermediateSurface(root, 'textured.glb', 1.8, {
      preferVertexColors: true,
    })
  );
  equal(forcedVc.hasChromaKeyMask, true);
});

test('linearFbxVertexColors undoes FBXLoader sRGB->linear conversion for Houdini linear @Cd', () => {
  const houdiniLinearHair: [number, number, number] = [0.22, 0.1, 0.05];
  // Simulate FBXLoader calling ColorManagement.colorSpaceToWorking(c, SRGBColorSpace)
  const doubleLinear = houdiniLinearHair.map((c) => {
    const tmp = new THREE.Color().setRGB(c, 0, 0, THREE.SRGBColorSpace);
    return tmp.r;
  }) as [number, number, number];

  const geo = makeColoredSphere(0.5, () => doubleLinear, { omitUVs: true });
  const root = new THREE.Group();
  root.userData = { sourceFormat: 'fbx' };
  root.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial()));

  const withSafeguard = solveSurfaceFlowField(
    extractIntermediateSurface(root, 'houdini.fbx', 1.8, {
      linearFbxVertexColors: true,
    })
  );
  const withoutSafeguard = solveSurfaceFlowField(
    extractIntermediateSurface(root, 'houdini.fbx', 1.8, {
      linearFbxVertexColors: false,
    })
  );

  // Safeguard restores the exact original linear @Cd value (within 1e-4)
  ok(
    Math.abs(withSafeguard.samples[0].cr - houdiniLinearHair[0]) < 1e-4,
    `Expected restored linear R ~${houdiniLinearHair[0]}, got ${withSafeguard.samples[0].cr}`
  );
  ok(
    Math.abs(withSafeguard.samples[0].cr - linearToSrgbChannel(doubleLinear[0])) < 1e-5
  );
  ok(
    withoutSafeguard.samples[0].cr < withSafeguard.samples[0].cr * 0.4,
    'Without safeguard, double-linearized R should be dramatically darker'
  );
});

test('handles multi-mesh group (head + hair + cuff), cm FBX scale, missing normals, and mirrored winding', () => {
  const root = new THREE.Group();
  root.userData = { sourceFormat: 'fbx' };

  // Houdini cm-scale head (green skin), missing normals
  const headGeo = makeColoredSphere(18, () => [0.02, 0.9, 0.02], {
    omitNormals: true,
    omitUVs: true,
  });
  const headMesh = new THREE.Mesh(headGeo, new THREE.MeshStandardMaterial());
  headMesh.name = 'head';
  headMesh.position.set(0, 100, 0);
  root.add(headMesh);

  // Separate hair cap mesh with negative X scale (mirrored winding)
  const hairGeo = makeColoredSphere(16, () => [0.2, 0.1, 0.05], {
    omitNormals: true,
    omitUVs: true,
  });
  const hairMesh = new THREE.Mesh(hairGeo, new THREE.MeshStandardMaterial());
  hairMesh.name = 'hair';
  hairMesh.position.set(0, 114, -2);
  hairMesh.scale.set(-1, 1, 1);
  root.add(hairMesh);

  // Separate cyan accessory cuff
  const cuffGeo = makeColoredSphere(5, () => [0.04, 0.85, 0.95], {
    omitUVs: true,
  });
  const cuffMesh = new THREE.Mesh(cuffGeo, new THREE.MeshStandardMaterial());
  cuffMesh.name = 'hair_cuff';
  cuffMesh.position.set(0, 96, -15);
  root.add(cuffMesh);

  const pipeline = new Mesh2HairPipeline();
  const analyzed = pipeline.setSource(root, 'houdini_multimesh.fbx', 1.8, {
    linearFbxVertexColors: true,
  });

  equal(analyzed.sourceFormat, 'fbx');
  equal(analyzed.hasChromaKeyMask, true);
  // Normalized height should be ~1.8 regardless of cm input scale
  const h = analyzed.boundsMax.y - analyzed.boundsMin.y;
  ok(Math.abs(h - 1.8) < 0.05, `Expected normalized height ~1.8, got ${h}`);

  // Normals computed on missing-normal meshes should be unit-length and not all hardcoded +Y
  let nonUpNormals = 0;
  for (let i = 0; i < analyzed.rawNormals.length; i += 3) {
    const nx = analyzed.rawNormals[i];
    const ny = analyzed.rawNormals[i + 1];
    const nz = analyzed.rawNormals[i + 2];
    const len = Math.hypot(nx, ny, nz);
    ok(Math.abs(len - 1) < 1e-3, `Expected unit normal, got length ${len}`);
    if (Math.abs(ny) < 0.9) nonUpNormals++;
  }
  ok(nonUpNormals > 50, 'Expected computed geometric normals across the sphere');

  // Verify mirrored hair mesh winding was corrected so triangle face normals align with outward vertex normals
  const triCount = analyzed.totalTriangles;
  let outwardAligned = 0;
  for (let t = 0; t < triCount; t++) {
    const s = analyzed.samples[t];
    const e1x = s.bx - s.ax,
      e1y = s.by - s.ay,
      e1z = s.bz - s.az;
    const e2x = s.cx - s.ax,
      e2y = s.cy - s.ay,
      e2z = s.cz - s.az;
    const fnx = e1y * e2z - e1z * e2y;
    const fny = e1z * e2x - e1x * e2z;
    const fnz = e1x * e2y - e1y * e2x;
    if (fnx * s.nx + fny * s.ny + fnz * s.nz > 0) outwardAligned++;
  }
  ok(
    outwardAligned / triCount > 0.95,
    `Expected >95% outward-aligned normals after mirrored winding fix, got ${outwardAligned}/${triCount}`
  );

  // Downstream segmentation must succeed cleanly on multi-mesh vertex-colored input
  const cfg = createDefaultPipelineConfig();
  const seg = pipeline.runSegmentation(cfg.segmentation);
  ok(seg.volume.activeSampleIndices.length > 0, 'Expected active hair triangles');
  ok(
    (seg.volume.zoneTriangleCounts.accessory ?? 0) > 0,
    'Expected cyan cuff accessory triangles detected'
  );
});

test('multi-material geometry.groups resolves per-triangle material slots', () => {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  // BoxGeometry has 6 groups (each 6 indices = 2 tris), materialIndex 0..5
  const mats = [
    new THREE.MeshStandardMaterial({ map: makeSolidDataTexture(0, 240, 0) }), // green
    new THREE.MeshStandardMaterial({ map: makeSolidDataTexture(0, 240, 0) }), // green
    new THREE.MeshStandardMaterial({ map: makeSolidDataTexture(0, 240, 0) }), // green
    new THREE.MeshStandardMaterial({ map: makeSolidDataTexture(0, 240, 0) }), // green
    new THREE.MeshStandardMaterial({ map: makeSolidDataTexture(80, 40, 20) }), // brown hair
    new THREE.MeshStandardMaterial({ map: makeSolidDataTexture(80, 40, 20) }), // brown hair
  ];
  const root = new THREE.Group();
  root.add(new THREE.Mesh(geo, mats));

  const surface = solveSurfaceFlowField(
    extractIntermediateSurface(root, 'multimat.glb', 1.8)
  );
  equal(surface.totalTriangles, 12);
  let greenCount = 0;
  let brownCount = 0;
  for (const s of surface.samples) {
    if (s.greenScore > 0.5) greenCount++;
    else if (s.cr > s.cg) brownCount++;
  }
  equal(greenCount, 8);
  equal(brownCount, 4);
});
