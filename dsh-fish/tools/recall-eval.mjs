/** Shared, read-only scoring for both retrieval implementations. No model calls. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

export function loadSuite(file) {
  const expanded = readJson(file)
  const originalFile = resolve(dirname(file), expanded.extends)
  const original = readJson(originalFile)
  const cases = [
    ...original.cases.map((c) => ({ ...c, split: 'development', corpus: 'original', cluster: 'original-32', original: true })),
    ...expanded.cases.map((c) => ({ ...c, corpus: 'expanded', original: false })),
  ]
  const corpora = { original: original.events, expanded: expanded.events }
  assert.equal(cases.length, 100)
  assert.equal(new Set(cases.map((c) => c.id)).size, 100, 'Duplicate case IDs')
  assert.equal(cases.filter((c) => c.split === 'holdout').length, 30)
  assert.equal(cases.filter((c) => c.original).length, 32)
  const clusters = new Map()
  for (const [name, events] of Object.entries(corpora)) {
    assert.equal(new Set(events.map((e) => e.id)).size, events.length, `${name}: duplicate events`)
  }
  for (const c of cases) {
    assert.ok(['development', 'holdout'].includes(c.split), `${c.id}: invalid split`)
    const previous = clusters.get(c.cluster)
    assert.ok(!previous || previous === c.split, `${c.cluster}: cluster crosses splits`)
    clusters.set(c.cluster, c.split)
    const eventIds = new Set(corpora[c.corpus].map((e) => e.id))
    for (const key of ['expect', 'expectAll', 'forbid', 'expectLinks', 'forbidLinks']) {
      for (const id of c[key] ?? []) assert.ok(eventIds.has(id), `${c.id}: missing ${key} ${id}`)
    }
    if (c.expectFirst) assert.ok(eventIds.has(c.expectFirst), `${c.id}: missing expectFirst`)
    const wanted = [...(c.expect ?? []), ...(c.expectAll ?? []), ...(c.expectFirst ? [c.expectFirst] : [])]
    if (!['negative', 'noise'].includes(c.family)) assert.ok(wanted.length, `${c.id}: no positive gold`)
    assert.ok(!wanted.some((id) => (c.forbid ?? []).includes(id)), `${c.id}: contradictory gold`)
  }
  return {
    name: expanded.name,
    now: Date.parse(expanded.now),
    timezone: expanded.timezone,
    cases,
    corpora,
    hashes: { original: sha256(readFileSync(originalFile)), expanded: sha256(readFileSync(file)) },
    provenance: expanded.provenance,
  }
}

export function scoreCase(c, out) {
  const got = out.rows.map((r) => String(r.id))
  const links = [...new Set(out.rows.flatMap((r) => [r.later?.id, r.earlier?.id].filter(Boolean).map(String)))]
  const relevant = [...new Set([...(c.expect ?? []), ...(c.expectAll ?? []), ...(c.expectFirst ? [c.expectFirst] : [])])]
  const negative = c.family === 'negative' || c.family === 'noise'
  const rank = got.findIndex((id) => relevant.includes(id)) + 1
  const hit = rank > 0
  const hitAll = (c.expectAll ?? []).every((id) => got.includes(id))
  const firstOk = c.expectFirst ? got[0] === c.expectFirst : null
  const forbidden = got.filter((id) => (c.forbid ?? []).includes(id))
  const missingLinks = (c.expectLinks ?? []).filter((id) => !links.includes(id))
  const forbiddenLinks = links.filter((id) => (c.forbidLinks ?? []).includes(id))
  const falseHit = forbidden.length > 0 || forbiddenLinks.length > 0 || (c.family === 'negative' && got.length > 0)
  const passed = negative
    ? !falseHit
    : hit && hitAll && firstOk !== false && !falseHit && !missingLinks.length
  return {
    id: c.id, family: c.family, split: c.split, cluster: c.cluster, original: c.original,
    query: c.query ?? '', negative, relevant, expectFirst: c.expectFirst ?? null,
    got, links, total: out.total, timeline: out.timeline, hit, hitAll, firstOk,
    rr: rank ? 1 / rank : 0, falseHit, forbidden, missingLinks, forbiddenLinks, passed,
  }
}

export function runSuite(suite, searchEvents, cases = suite.cases) {
  return cases.map((c) => scoreCase(c, searchEvents(suite.corpora[c.corpus], c.query ?? '', {
    now: suite.now, ...(suite.asOf === undefined ? {} : { asOf: suite.asOf }), days: c.days, kind: c.typeFilter, limit: 5,
    solidIds: new Set(c.solidIds?.length ? c.solidIds : (suite.solidByCorpus?.[c.corpus] ?? [])), weigh: c.weigh !== false,
  })))
}

export function summarize(rows) {
  const positive = rows.filter((r) => !r.negative)
  const negative = rows.filter((r) => r.negative)
  const first = positive.filter((r) => r.expectFirst)
  return {
    total: rows.length, passed: rows.filter((r) => r.passed).length,
    positive: positive.length, hit: positive.filter((r) => r.hit).length,
    hitAt5: positive.length ? positive.filter((r) => r.hit).length / positive.length : null,
    mrrAt5: positive.length ? positive.reduce((n, r) => n + r.rr, 0) / positive.length : null,
    firstAsked: first.length, firstOk: first.filter((r) => r.firstOk).length,
    negatives: negative.length, negativeFalseHits: negative.filter((r) => r.falseHit).length,
    allCasesWithForbidden: rows.filter((r) => r.falseHit).length,
  }
}

function rng(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
}

export function compareRows(baseline, candidate) {
  assert.deepEqual(baseline.map((r) => r.id), candidate.map((r) => r.id))
  const changes = baseline.map((b, i) => {
    const c = candidate[i]
    return { id: b.id, cluster: b.cluster, split: b.split, family: b.family,
      baselinePassed: b.passed, candidatePassed: c.passed,
      rrDelta: c.rr - b.rr, firstDelta: Number(c.firstOk) - Number(b.firstOk),
      changed: JSON.stringify([b.got, b.links]) !== JSON.stringify([c.got, c.links]) }
  })
  const wins = changes.filter((c) => !c.baselinePassed && c.candidatePassed).length
  const losses = changes.filter((c) => c.baselinePassed && !c.candidatePassed).length
  const clusters = [...new Set(changes.map((c) => c.cluster))]
    .map((name) => changes.filter((c) => c.cluster === name))
  const random = rng(194100)
  const deltas = []
  // Resample scenario clusters, not individual paraphrases of one event.
  for (let n = 0; n < 10000 && clusters.length; n++) {
    let sum = 0
    let count = 0
    for (let j = 0; j < clusters.length; j++) {
      const group = clusters[Math.floor(random() * clusters.length)]
      count += group.length
      for (const c of group) sum += Number(c.candidatePassed) - Number(c.baselinePassed)
    }
    deltas.push(sum / count)
  }
  deltas.sort((a, b) => a - b)
  return {
    wins, losses, ties: changes.length - wins - losses,
    changedRankings: changes.filter((c) => c.changed).length,
    scenarioClusters: clusters.length,
    pairedPassDelta: changes.length ? (wins - losses) / changes.length : null,
    clusterBootstrap95: deltas.length ? [deltas[250], deltas[9749]] : null,
    bootstrap: { seed: 194100, samples: 10000, unit: 'scenario cluster; original 32 share one cluster' },
    changes,
  }
}
