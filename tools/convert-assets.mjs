import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import obj2gltf from 'obj2gltf'
import { NodeIO } from '@gltf-transform/core'
import { prune, dedup, weld, simplify, compactPrimitive } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'asset-source')
const WORK = path.join(SRC, '_work')
const OUT = process.env.MODELS_OUT || path.join(ROOT, 'public', 'models')

// ---------------- What to convert ----------------
// lod: also writes a simplified copy (Name_lod.glb) for far-away drawing
// skip: names to leave out
// forceMap: gives every material a texture reference so the UV coordinates are kept
// copyTextures: copies the palette images next to the models
// clean: deletes the old output folder first
const JOBS = [
  {
    type: 'obj',
    out: 'nature',
    pack: /Ultimate[ _]Nature[ _]Pack/i,
    want: [
      /^PineTree_[1-5]$/, /^CommonTree_[1-5]$/, /^BirchTree_[1-5]$/,
      /^Willow_[1-5]$/, /^PalmTree_[1-4]$/,
      /^PineTree_Snow_[1-5]$/, /^CommonTree_Autumn_[1-5]$/, /^BirchTree_Autumn_[1-5]$/,
      /^PineTree_Autumn_[1-5]$/,
      /^Rock_[1-7]$/, /^Rock_Moss_[1-3]$/, /^Rock_Snow_[1-3]$/,
      /^(Bush|BushBerries)(_\d+)?$/, /^Grass(_\d+)?$/, /^Grass_Short$/,
      /^Flowers$/, /^Plant(_\d+)?$/, /^Wheat$/, /^Corn(_\d+)?$/, /^Lilypad$/,
      /^TreeStump(_Moss)?$/, /^WoodLog(_Moss)?$/,
    ],
    // sloppy: merges nearby geometry even across separate pieces (needed for low-poly trees)
    lod: { ratio: 0.12, error: 0.2, only: /Tree|Willow/, sloppy: true },
  },
  {
    type: 'obj',
    out: 'city',
    pack: /Ultimate[ _]Textured[ _]Building[ _]Pack/i,
    want: [/^\dStory/, /^Sign_/, /^CasinoSign$/],
    skip: [/_Base$/, /_Mat$/],
    forceMap: 'Texture_Light.png',
    copyTextures: true,
    clean: true,
    lod: { ratio: 0.3, only: /Story/ },
  },
  {
    type: 'obj',
    out: 'cars',
    pack: /Realistic[ _]Car[ _]Pack/i,
    want: [/.*/],
  },
  {
    type: 'obj',
    out: 'farm',
    pack: /Farm[ _]Buildings/i,
    want: [/.*/],
  },
  {
    type: 'obj',
    out: 'farm',
    pack: /Farm[ _]Animals/i,
    want: [/^(Pig|Sheep|Pug|Llama|Horse|Cow|Zebra)$/],
  },
  {
    type: 'gltf',
    out: 'characters',
    pack: /Ultimate[ _]Animated[ _]Character[ _]Pack/i,
    names: [
      'Casual_Male', 'Casual_Female', 'Casual2_Male', 'Casual2_Female',
      'Casual3_Male', 'Casual3_Female', 'Suit_Male', 'Suit_Female',
      'Worker_Male', 'Chef_Male', 'OldClassy_Male', 'Cowboy_Male', 'BlueSoldier_Male',
    ],
    keep: ['Idle', 'Walk', 'Run', 'Jump', 'SitDown', 'PickUp', 'Walk_Carry', 'Punch'],
  },
  {
    type: 'gltf',
    out: 'animals',
    pack: /Ultimate[ _]Animated[ _]Animals/i,
    names: ['Cow', 'Horse', 'Donkey', 'Deer', 'Stag', 'Husky', 'ShibaInu', 'Fox'],
    keep: ['Idle', 'Idle_2', 'Idle_Headlow', 'Walk', 'Gallop', 'Eating'],
  },
]

// ---------------- Helpers ----------------
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '_work') continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

const ext = (f) => path.extname(f).toLowerCase()
const mb = (n) => (n / 1e6).toFixed(1)

// Writes a much lighter copy of a model (used for the mid and far distance)
async function makeLod(glbPath, lodPath, lod, io) {
  const doc = await io.read(glbPath)
  if (!lod.sloppy) {
    await doc.transform(
      weld({ tolerance: 0.001, toleranceNormal: Math.PI }),
      simplify({ simplifier: MeshoptSimplifier, ratio: lod.ratio, error: 0.05 }),
      prune()
    )
  } else {
    // Low-poly trees are many small closed pieces, which the normal simplifier cannot reduce.
    // The sloppy simplifier merges them into simple blobs. Normals are dropped so the game
    // recomputes flat (faceted) normals.
    await doc.transform(weld({ tolerance: 0.002, toleranceNormal: Math.PI }))
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const posAcc = prim.getAttribute('POSITION')
        const idxAcc = prim.getIndices()
        if (!posAcc || !idxAcc) continue
        const pos = new Float32Array(posAcc.getArray())
        const idx = new Uint32Array(idxAcc.getArray())
        const target = Math.max(12, Math.floor((idx.length * lod.ratio) / 3) * 3)
        const [out] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, target, lod.error ?? 0.08)
        if (out.length < 3) continue
        idxAcc.setArray(out)
        prim.setAttribute('NORMAL', null)
        compactPrimitive(prim)
      }
    }
    await doc.transform(prune())
  }
  await io.write(lodPath, doc)
}

async function convertObjJob(job, idx, files, io) {
  const packFiles = files.filter((f) => job.pack.test(f))
  if (!packFiles.length) {
    console.log(`  !! pack not found in asset-source: ${job.pack}`)
    return
  }

  const objs = new Map()
  for (const f of packFiles) {
    if (ext(f) !== '.obj') continue
    const name = path.basename(f, path.extname(f))
    if (!job.want.some((re) => re.test(name))) continue
    if (job.skip && job.skip.some((re) => re.test(name))) continue
    if (!objs.has(name)) objs.set(name, f)
  }

  // Work folder: models + every texture of the pack side by side, so textures are always found
  const work = path.join(WORK, `${job.out}_${idx}`)
  fs.mkdirSync(work, { recursive: true })
  for (const f of packFiles) {
    if (ext(f) === '.png' && !/preview/i.test(path.basename(f))) {
      fs.copyFileSync(f, path.join(work, path.basename(f)))
    }
  }

  const outDir = path.join(OUT, job.out)
  if (job.clean) fs.rmSync(outDir, { recursive: true, force: true })
  fs.mkdirSync(outDir, { recursive: true })

  if (job.copyTextures) {
    const tdir = path.join(outDir, 'textures')
    fs.mkdirSync(tdir, { recursive: true })
    for (const f of packFiles) {
      if (ext(f) === '.png' && /Texture_/.test(path.basename(f))) {
        fs.copyFileSync(f, path.join(tdir, path.basename(f)))
      }
    }
  }

  let ok = 0
  let lods = 0
  for (const [name, objPath] of objs) {
    const dst = path.join(work, name + '.obj')
    fs.copyFileSync(objPath, dst)
    const text = fs.readFileSync(objPath, 'utf8')

    for (const m of text.matchAll(/^mtllib\s+(.+)$/gm)) {
      const mtlName = path.basename(m[1].trim().replace(/\\/g, '/'))
      const mtlSrc = path.join(path.dirname(objPath), mtlName)
      if (fs.existsSync(mtlSrc)) {
        let fixed = fs
          .readFileSync(mtlSrc, 'utf8')
          .replace(/^(\s*(?:map_\w+|bump)\s+)(.+)$/gim, (_, a, b) =>
            a + path.basename(b.trim().replace(/\\/g, '/'))
          )
        if (job.forceMap && !/^\s*map_Kd/im.test(fixed)) {
          fixed = fixed.replace(/^(newmtl .*)$/gm, `$1\nmap_Kd ${job.forceMap}`)
        }
        fs.writeFileSync(path.join(work, mtlName), fixed)
      } else {
        console.log(`  (no .mtl found for ${name}, it will be plain gray)`)
      }
    }

    const glbPath = path.join(outDir, name + '.glb')
    try {
      const glb = await obj2gltf(dst, { binary: true })
      fs.writeFileSync(glbPath, glb)
      ok++
    } catch (e) {
      console.log(`  !! failed ${name}: ${e.message}`)
      continue
    }

    if (job.lod && (!job.lod.only || job.lod.only.test(name))) {
      try {
        await makeLod(glbPath, path.join(outDir, name + '_lod.glb'), job.lod, io)
        lods++
      } catch (e) {
        console.log(`  (no simplified copy for ${name}: ${e.message})`)
      }
    }
  }
  console.log(`  ${job.out}: converted ${ok} of ${objs.size} models, ${lods} simplified copies`)
}

async function convertGltfJob(job, files, io) {
  const packFiles = files.filter((f) => job.pack.test(f) && ext(f) === '.gltf')
  if (!packFiles.length) {
    console.log(`  !! pack not found in asset-source: ${job.pack}`)
    return
  }
  const outDir = path.join(OUT, job.out)
  fs.mkdirSync(outDir, { recursive: true })

  const keep = new Set(job.keep)
  const missing = []
  let ok = 0

  for (const name of job.names) {
    const f = packFiles.find((p) => path.basename(p, '.gltf') === name)
    if (!f) {
      missing.push(name)
      continue
    }
    try {
      const doc = await io.read(f)
      for (const a of doc.getRoot().listAnimations()) {
        if (!keep.has(a.getName())) a.dispose()
      }
      await doc.transform(dedup(), prune())
      await io.write(path.join(outDir, name + '.glb'), doc)
      ok++
    } catch (e) {
      console.log(`  !! failed ${name}: ${e.message}`)
    }
  }
  console.log(`  ${job.out}: converted ${ok} of ${job.names.length} models`)
  if (missing.length) console.log(`  !! MISSING: ${missing.join(', ')}`)
}

// ---------------- Main ----------------
async function main() {
  if (!fs.existsSync(SRC)) {
    console.log('Folder asset-source not found. Create it and unzip the packs into it.')
    process.exit(1)
  }
  fs.rmSync(WORK, { recursive: true, force: true })
  const files = walk(SRC)
  console.log(`Found ${files.length} files in asset-source\n`)

  await MeshoptSimplifier.ready
  const io = new NodeIO()
  for (let i = 0; i < JOBS.length; i++) {
    const job = JOBS[i]
    console.log(`[${i + 1}/${JOBS.length}] ${job.out}`)
    if (job.type === 'obj') await convertObjJob(job, i, files, io)
    else await convertGltfJob(job, files, io)
  }

  fs.rmSync(WORK, { recursive: true, force: true })
  writeManifest()
}

// Summary + manifest (the game reads this list)
function writeManifest() {
  const manifest = { lod: {} }
  console.log('\n===== SUMMARY =====')
  for (const sub of ['nature', 'city', 'cars', 'farm', 'characters', 'animals']) {
    const dir = path.join(OUT, sub)
    const all = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.glb')) : []
    const base = all.filter((f) => !f.endsWith('_lod.glb'))
    const lods = all.filter((f) => f.endsWith('_lod.glb'))
    const bytes = all.reduce((s, f) => s + fs.statSync(path.join(dir, f)).size, 0)
    manifest[sub] = base.map((f) => f.replace(/\.glb$/, '')).sort()
    if (lods.length) manifest.lod[sub] = lods.map((f) => f.replace(/_lod\.glb$/, '')).sort()
    console.log(
      `${sub.padEnd(11)} ${String(base.length).padStart(3)} models  ${String(lods.length).padStart(3)} simplified  ${mb(bytes)} MB`
    )
  }

  const texDir = path.join(OUT, 'city', 'textures')
  manifest.cityTextures = fs.existsSync(texDir)
    ? fs.readdirSync(texDir).filter((f) => f.endsWith('.png')).map((f) => f.replace(/^Texture_/, '').replace(/\.png$/, '')).sort()
    : []
  console.log(`city colour palettes: ${manifest.cityTextures.join(', ')}`)

  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2))
  console.log('\nWrote public/models/manifest.json')
}

// Rebuilds only the simplified copies (Name_lod.glb) from the models already in public/models.
// Does not read asset-source. Run: node tools/convert-assets.mjs --lod-only
async function lodOnly() {
  await MeshoptSimplifier.ready
  const io = new NodeIO()
  for (const job of JOBS) {
    if (!job.lod) continue
    const dir = path.join(OUT, job.out)
    if (!fs.existsSync(dir)) continue
    const names = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.glb') && !f.endsWith('_lod.glb'))
      .map((f) => f.replace(/\.glb$/, ''))
      .filter((n) => !job.lod.only || job.lod.only.test(n))
    let n = 0
    for (const name of names) {
      try {
        await makeLod(path.join(dir, name + '.glb'), path.join(dir, name + '_lod.glb'), job.lod, io)
        n++
      } catch (e) {
        console.log(`  (no simplified copy for ${name}: ${e.message})`)
      }
    }
    console.log(`${job.out}: rebuilt ${n} simplified copies`)
  }
  writeManifest()
}

const run = process.argv.includes('--lod-only') ? lodOnly : main
run().catch((e) => {
  console.error(e)
  process.exit(1)
})