// prebake.strudel, rewritten for MeowMeow (link it in SETTINGS > // PREBAKE).
//
// What's different from the Strudel version:
//   - No mini-notation: strings are plain strings. "<1 0 0 0>*16" is cat(1, 0, 0, 0).fast(16),
//     "x!16" is pure(1).fast(16), and <a@3 b> with weights is alt([3, a], b) (defined below).
//     A sample with an index is s('dsd').n(1), not s("dsd:1").
//   - Functions that make a new pattern use define(), so mondo can call them: `$ zap .8`.
//     With no arguments, put them in brackets: `$ (roll)`.
//   - Pattern methods with optional arguments use method(), so mondo can call them too: `# sc`,
//     `# nsc 2 4`. Mondo passes every argument as a pattern.
//   - Lines with s play through MeowMeow's synth; a MIDI CC (voc) must be on a line without s.
//   - Left out, because dough or MeowMeow can't do them: comb, spinor, disperse (FX / audioin),
//     roller and protobass (wavetables), bend (buses), UISlider (DOM), oneshot (getTime) and
//     Glossing's glide (superdough internals; MeowMeow's own `glide` control glides instead).
//     flood keeps its reverb; dough has no `dry`.

// ---- helpers --------------------------------------------------------------------------------

// A pattern method that mondo can call as `# name a b` (the pattern is the last argument there).
function method(name, fn) {
  Pattern.prototype[name] = fn
  strudelScope[name] = (...args) => {
    const pat = args.pop()
    return fn.apply(pat, args)
  }
}

// <a b c> with weights, without mini-notation: alt([3, 'F'], 'B') is <F@3 B>.
function alt(...steps) {
  const weighted = steps.map((x) => (Array.isArray(x) ? x : [1, x]))
  const total = weighted.reduce((sum, [w]) => sum + w, 0)
  return stepcat(...weighted).slow(total)
}

// The old name for define, so code written against the Strudel version keeps working.
const registerFunc = define

register('pg', (pgain, x) => {
  return x.mul(postgain(pgain))
})

define('DX', (env = 8, fm = 2, harm = 2) => s('sine')
  .fm(fm).fmenv(env).fmh(harm).fmdecay(.2))

// tb303 style filter envelope control between 0 & 1 values for useful range
register('acidenv', (x, pat) => pat.ms20(0.17)
  .lpenv(x).lps(.34).lpd(.15).lpq(.3)
)

setGainCurve(x => Math.pow(x, 2))

// ---- orbit solo / mute ----------------------------------------------------------------------
// MeowMeow's S$ and _$ solo and mute whole lines; these work per orbit, inside a line.
let soloedOrbits = []
let mutedOrbits = []
// a plain value from a mondo argument (always a pattern) or from JavaScript
const plain = (x) => (isPattern(x) ? x.firstCycle(true)[0]?.value : x)
// `$ solo 2 3`, `$ (solo)` to clear; js`solo(2, 3)` still works
define('solo', (...orbits) => { soloedOrbits = orbits.map(plain); return silence })
define('soloOrbit', (...orbits) => { soloedOrbits = orbits.map(plain); return silence })
define('mute', (...orbits) => { mutedOrbits = orbits.map(plain); return silence })
register('o', (orbit, pat) => {
  pat = pat.orbit(orbit)
  if (mutedOrbits.includes(orbit)) {
    return pat.hush()
  }
  if (!soloedOrbits.length || soloedOrbits.includes(orbit)) {
    return pat
  }
  return pat.hush()
})

// ---- cues -------------------------------------------------------------------------------------
// `$ setCue 1` (or setCue(1) in a js`...` block), then `# cue 1` plays a line only on cue 1.
// (col sets a colour, which MeowMeow doesn't draw; it's kept so cue reads the same.)
method('col', function (col) {
  const colors = ['#50d1f8', '#E91E63', '#8EDF5F', '#995CD0', '#EC7744', '#5549B7', '#F9E03D']
  return this.color(pick(colors, reify(col)))
})

let CUE = reify(0)
const sameCue = (a, b) => String(a) === String(b)
const getCue = () => CUE
define('setCue', (cue) => { CUE = reify(cue); return silence })
// pick one of several values by the current cue: cue(a, b, c)
function cue(...inp) { return pick(inp, CUE) }

method('cue', function (cues, cb) {
  cues = reify(cues)
  return getCue().innerBind((c) => cues.innerBind((list) => {
    list = [list].flat()
    if (list.some((x) => sameCue(x, c))) return cb?.(this).col(c) ?? this.col(c)
    if (cb == null) return silence
    return this.col(c)
  }))
})

method('oncue', function (cues, cb) {
  cues = reify(cues)
  return getCue().innerBind((c) => cues.innerBind((list) => {
    list = [list].flat()
    if (!list.some((x) => sameCue(x, c))) return this
    return cb(this.col(c))
  }))
})

register('accent', (accent, pat) => {
  if (accent == 0) {
    return pat
  }
  return pat.mul(velocity(1 + (accent / 8)))
    .mul(lpenv(1 + (accent / 5))).lpd(.13).lpa(.01)
})

// ---- arranging (JavaScript) --------------------------------------------------------------------
// These take lists of patterns, which mondo can't write. Build the arrangement in a js`...` block
// and name it: js`define('song', track([bd, sd], 2, '--0--1', 2, '1--0--'))` then `$ song`.

// tracker style arrangement
function track(...input) {
  const patterns = input.shift()
  const mods = Array.isArray(input.at(-1)) ? input.pop() : undefined
  if (input.length % 2 !== 0) {
    throw new Error('Arrange needs a length paramter for each pattern (length, pattern, length, pattern)')
  }
  const sects = []
  let total = 0
  for (let i = 0; i < input.length; i += 2) {
    const inp = [input.at(i)].flat()
    const cycles = inp.at(0)
    const start = inp.at(1) ?? 0
    total += cycles
    const cpat = reify(input.at(i + 1)).innerBind((str) => {
      const pats = []
      String(str).split(/-+/).forEach((val, index) => {
        if (val == false) {
          return
        }
        let newPat = patterns.at(index)
        mods?.forEach(([mod, callback]) => {
          if (val != mod) {
            return
          }
          newPat = callback(newPat)
        })
        pats.push(newPat)
      })
      return stack(...pats)
    })
    sects.push([cycles, cpat.ribbon(start, cycles).fast(cycles)])
  }
  return stepcat(...sects).slow(total)
}

// Quick arrange: ar(4, pat1, 2, pat2)
function ar(...input) {
  if (input.length % 2 !== 0) {
    throw new Error('Arrange needs a length paramter for each pattern (length, pattern, length, pattern)')
  }
  const sects = []
  let total = 0
  for (let i = 0; i < input.length; i += 2) {
    const inp = [input.at(i)].flat()
    const cycles = inp.at(0)
    const start = inp.at(1) ?? 0
    total += cycles
    sects.push([cycles, reify(input.at(i + 1)).ribbon(start, cycles).fast(cycles)])
  }
  return stepcat(...sects).slow(total)
}

const p = stack

function blockArrange(patArr, modifiers = []) {
  return stack(
    ...patArr.map(([pat, maskPat]) => {
      pat = [pat].flat()
      return reify(maskPat).fmap((m) => {
        return stack(...pat.map((one) => {
          if (m == 0) {
            return
          }
          const ms = m.toString()
          let newPat = one
          if (ms.includes('R')) {
            newPat = newPat.restart(1)
          }
          if (ms.includes('B')) {
            newPat = newPat.rev().speed(-1)
          }
          modifiers.forEach(([mod, callback]) => {
            if (mod(ms)) {
              newPat = callback(newPat)
            }
          })
          return newPat
        }).filter(Boolean))
      }).innerJoin()
    }).flat()
  )
}

// ---- rhythm ---------------------------------------------------------------------------------------

// fill in gaps between events
register('fill', function (pat) {
  return new Pattern(function (state) {
    const lookbothways = 1
    // Expand the query window
    const haps = pat.query(state.withSpan((span) => new TimeSpan(span.begin.sub(lookbothways), span.end.add(lookbothways))))
    const onsets = haps.map((hap) => hap.whole.begin)
      // sort fractions
      .sort((a, b) => a.compare(b))
      // make unique
      .filter((x, i, arr) => i == (arr.length - 1) || x.ne(arr[i + 1]))
    const newHaps = []
    for (const hap of haps) {
      // Ignore if the part starts after the original query
      if (hap.part.begin.gte(state.span.end)) {
        continue
      }
      // Find the next onset, to use as an offset
      const next = onsets.find((onset) => onset.gte(hap.whole.end))
      // If there is no next onset, the query window is not large enough. Bail out to avoid a crash.
      if (next === undefined) {
        continue
      }
      // Ignore if the part ended before the original query, and hasn't expanded inside
      if (next.lte(state.span.begin)) {
        continue
      }
      const whole = new TimeSpan(hap.whole.begin, next)
      // Constrain part to original query
      const part = new TimeSpan(hap.part.begin.max(state.span.begin), next.min(state.span.end))
      newHaps.push(new Hap(whole, part, hap.value, hap.context, hap.stateful))
    }
    return newHaps
  })
})

register('trancegate', (density, seed, length, x) => {
  density = reify(density).add(.5)
  return x.struct(rand.mul(density).round().seg(16).rib(seed, length).fill()).clip(.7)
})

// rhythmgen (rgen for short): a 16-step random rhythm whose steps each last until the next one
// plays, as a signal: `# struct (rgen 2) # clip .7`, `# struct (rgen 2 .6 .5)`.
// seed: which random rhythm (a few are swapped for nicer ones); density (optional, .5): how many of
// the 16 steps play (0-1); length (optional, 1): how many cycles before it repeats.
const RGEN_SEEDS = new Map([
  [0, 45], [1, 116], [2, 99], [3, 100], [4, 107], [5, 53], [6, 57], [7, 58], [8, 67], [9, 81],
  [10, 89], [11, 115], [12, 8], [13, 118], [14, 120], [15, 144], [16, 149], [17, 161], [18, 197],
  [19, 206], [20, 209], [21, 230], [22, 269], [23, 274], [24, 293], [24, 295], [25, 308], [31, 37],
  [32, 40], [33, 59], [34, 63], [35, 65], [36, 68], [37, 70], [37, 225],
])
// The rhythm repeats every `length` cycles, so it is worked out for one loop: the steps that play,
// each held until the next (the last until the first comes round again), as one fixed pattern.
const rhythmFor = (amt, seed, length) => {
  const loop = Fraction(Number(length))
  const steps = pure(1).fast(16).degradeBy(1 - Number(amt)).rib(RGEN_SEEDS.get(Number(seed)) ?? Number(seed), Number(length))
  const onsets = steps.queryArc(0, loop).filter((h) => h.hasOnset()).map((h) => h.whole.begin).sort((a, b) => a.compare(b))
  return onsets.length === 0 ? silence
    : timeCat(...onsets.map((t, i) => [(onsets[i + 1] ?? onsets[0].add(loop)).sub(t), pure(1)])).slow(loop).late(onsets[0])
}
// Plain numbers: the rhythm is made once, here. Patterns of them (<.6 .9>, a slider) are read in
// real time, so the rhythm changes with the cycle, and is made again for each value as it's queried.
const plainValue = (x) => (isPattern(x) ? x.__pure : x)
const rhythmgen = (seed, density = .5, length = 1) => {
  if ([seed, density, length].every((x) => plainValue(x) !== undefined))
    return rhythmFor(plainValue(density), plainValue(seed), plainValue(length))
  return reify(seed).fmap((s) => reify(density).fmap((d) => reify(length).fmap((l) => rhythmFor(d, s, l)).innerJoin()).innerJoin()).innerJoin()
}
define('rhythmgen', rhythmgen)
define('rgen', rhythmgen)

// Better trancegate: gates the pattern with rhythmgen and holds each note .7 of its step,
// `# tgate .6 2 .5`. (register reads each argument in real time and passes plain values.)
register('tgate', (amt, seed, length, pat) => pat.struct(rhythmFor(amt, seed, length)).clip(.7))

// patterngen (pgen for short): one of your own rhythms from PGEN_PATTERNS, as 16th notes, with a
// density control: `# struct (pgen trance .5)`, `# struct (pgen 2 <.3 .7> 1)`.
// name: a name from the list or its number (0 is the first); density: 0 is empty, 1 is every 16th;
// seed: a different order for steps coming in and going out.
// Each entry is one pattern or a list from sparse to dense. The list is spread evenly over the
// density range, with empty at 0 and full at 1: one pattern sits at .5, three at .25 .5 .75.
// Between two neighbours density crossfades: steps only in the denser one come in (strong beats
// first), steps only in the sparser one go out (weak beats first).
// Write patterns like mondo: 1 is a hit, @ holds the hit before it one more 16th, 0 is a rest; 16
// steps a cycle (trance is written 8 a line, half a cycle). Spaces, new lines and | are ignored.
// A hit lasts through its @s, until the next hit that plays or a 0, so the hits left as density
// drops keep the length you wrote. An @ at the start holds the pattern's last hit (it loops).
// Patterns in one list can differ in length (a 2-cycle one repeats to fill a 4-cycle one).
const PGEN_PATTERNS = {

  four: [
    `1 @ @ @ @ @ @ @ 1 @ @ @ @ @ @ @
     1 @ @ @ @ @ @ @ 1 @ @ @ @ @ @ @
     1 @ @ @ @ @ @ @ 1 @ @ @ @ @ @ @
     1 @ @ @ @ @ @ @ 1 @ @ @ 1 @ 1 @`,
    ` 1 @ @ @ 1 @ @ @ 1 @ @ @ 1 @ @ @  
      1 @ @ @ 1 @ @ @ 1 @ @ @ 1 @ @ @
      1 @ @ @ 1 @ @ @ 1 @ @ @ 1 @ @ @
      1 @ @ @ 1 @ @ @ 1 @ @ @ 1 @ 1 @`,
    `1 @ 1 @ 1 @ 1 @ 1 @ 1 @ 1 @ 1 @
     1 @ 1 @ 1 @ 1 @ 1 @ 1 @ 1 @ 1 @
     1 @ 1 @ 1 @ 1 @ 1 @ 1 @ 1 @ 1 @
     1 @ 1 @ 1 @ 1 @ 1 @ 1 0 1 1 1 1`,
  ],
  breaks: [
    `1 @ @ @ @ @ @ @ @ @ 1 @ @ @ @ @
     1 @ @ @ @ @ @ @ @ @ 1 @ @ @ @ @
     1 @ @ @ @ @ @ @ @ @ 1 @ @ @ @ @
     1 @ @ @ @ @ @ 1 @ @ 1 @ @ @ @ @`,
    `1 @ @ @ @ @ @ 1 @ @ 1 @ @ @ @ @
     1 @ @ @ @ @ @ 1 @ @ 1 @ @ @ 1 @
     1 @ @ @ @ @ @ 1 @ @ 1 @ @ @ @ @
     1 @ 1 @ @ @ @ 1 @ @ 1 @ @ @ 1 @`,
  ],
  breaks2: [
    `1 @ @ @ @ @ @ 1 @ @ @ @ @ @ @ @
     1 @ @ @ @ @ @ 1 @ @ @ @ @ @ 1 @
     1 @ @ @ @ @ @ 1 @ @ @ @ @ @ @ @
     1 @ 1 @ @ @ @ 1 @ @ @ @ @ @ 1 1`,
    `1 @ @ @ @ @ @ 1 @ 1 @ @ @ @ @ @
     1 @ @ @ @ @ @ 1 @ 1 @ @ @ @ 1 @
     1 @ @ @ @ @ @ 1 @ 1 @ @ @ @ @ @
     1 @ @ @ @ @ @ 1 @ 1 @ @ 1 @ 1 @`,
    `1 @ 1 @ @ @ @ 1 @ 1 @ @ @ @ @ @
     @ @ 1 @ @ @ @ 1 @ 1 1 @ @ @ 1 @
     1 @ 1 @ @ @ @ 1 @ 1 @ @ @ @ @ @
     1 @ 1 @ @ @ @ 1 @ 1 1 @ 1 @ 1 1`,
  ],
  jersey: [
    `1 @ @ @ 1 @ @ @ 1 @ @ @ 1 @ @ @
     1 @ @ @ 1 @ @ @ 1 @ @ @ 1 @ @ @
     1 @ @ @ 1 @ @ @ 1 @ @ @ 1 @ @ @
     1 @ @ @ 1 @ @ @ 1 @ @ @ 1 @ 1 @`,

    `1 @ @ @ 1 @ @ @ 1 @ @ 1 @ @ 1 @
     1 @ @ @ 1 @ @ @ 1 @ @ 1 @ @ 1 @
     1 @ @ @ 1 @ @ @ 1 @ @ 1 @ @ 1 @
     1 @ @ @ 1 @ @ @ 1 @ 1 1 @ @ 1 @`,

    `1 @ @ 1 @ @ 1 @ 1 @ @ 1 @ @ 1 @
     1 @ @ 1 @ @ 1 @ 1 @ @ 1 @ @ 1 @
     @ @ @ 1 @ @ 1 @ 1 @ @ 1 @ @ 1 @
     1 @ @ 1 @ @ 1 @ 1 1 1 1 @ @ 1 @`,
  ],
  dubstep:
    `1 @ @ @ @ @ @ @ @ @ @ @ @ @ @ @
     @ @ @ @ @ @ 1 @ @ @ @ @ @ @ @ @
     1 @ @ @ 1 @ @ @ @ @ @ @ @ @ @ @
     @ @ @ @ @ @ 1 @ @ @ @ @ 1 @ 1 @`,


     
}
// A pattern's steps: 'hit', 'hold' or 'rest'.
const pgenParse = (src) => src.split(/[\s|]+/).filter(Boolean).map((t) => {
  if (t === '1' || t === 'x') return 'hit'
  if (t === '@') return 'hold'
  if (t === '0' || t === '.' || t === '~') return 'rest'
  throw new Error(`pgen: "${t}" isn't a step (1, @ or 0)`)
})
// How many 16ths each hit lasts as written: itself and the @s after it (round the loop).
const pgenSpans = (steps) => steps.map((s, i) => {
  if (s !== 'hit') return 0
  let n = 1
  while (n < steps.length && steps[(i + n) % steps.length] === 'hold') n++
  return n
})
const pgenHash = (n) => {
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b); n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}
const pgenCache = new Map()
// For one entry and seed: its length in 16ths, and dur(step, density): how many 16ths the step
// plays for at that density (0 when it doesn't play).
const pgenRules = (name, seed) => {
  const key = `${name}|${seed}`
  if (pgenCache.has(key)) return pgenCache.get(key)
  let entry = PGEN_PATTERNS[name] ?? Object.values(PGEN_PATTERNS)[Number(name)]
  if (entry === undefined) throw new Error(`pgen: no pattern called ${name}`)
  const parsed = [entry].flat().map(pgenParse)
  const length = Math.max(...parsed.map((p) => p.length))
  const tile = (p) => Array.from({ length }, (_, k) => p[k % p.length])
  // empty, your patterns, full; each tiled to the longest. Full's hits last until the next one.
  const levels = [Array(length).fill(false), ...parsed.map((p) => tile(p.map((s) => s === 'hit'))), Array(length).fill(true)]
  const spans = [Array(length).fill(0), ...parsed.map((p) => tile(pgenSpans(p))), Array(length).fill(length)]
  const strength = (i) => {
    const p = i % 16
    const metre = p === 0 ? 4 : p % 8 === 0 ? 3 : p % 4 === 0 ? 2 : p % 2 === 0 ? 1 : 0
    return metre + 2.5 * pgenHash(Number(seed) * 7919 + i)
  }
  // segs[i][step]: how the step behaves between level i and i+1, as [kind, point along the segment]
  const segs = levels.slice(1).map((next, s) => {
    const prev = levels[s], seg = new Array(length)
    for (let c = 0; c < length; c += 16) {
      const cycle = Array.from({ length: Math.min(16, length - c) }, (_, k) => c + k)
      const adds = cycle.filter((i) => next[i] && !prev[i]).sort((a, b) => strength(b) - strength(a))
      const drops = cycle.filter((i) => prev[i] && !next[i]).sort((a, b) => strength(a) - strength(b))
      cycle.forEach((i) => { seg[i] = [prev[i] ? 'on' : 'off'] })
      adds.forEach((i, j) => { seg[i] = ['add', j / adds.length] })
      drops.forEach((i, j) => { seg[i] = ['drop', j / drops.length] })
    }
    return seg
  })
  const plays = (s, x, step) => {
    const [kind, t] = segs[s][step]
    return kind === 'on' || (kind === 'add' && x > t) || (kind === 'drop' && x <= t)
  }
  const dur = (step, d) => {
    const pos = Math.min(Math.max(Number(d), 0), 1) * segs.length
    const s = Math.min(Math.floor(pos), segs.length - 1)
    const x = pos - s // 0 at level s, 1 at level s + 1
    if (!plays(s, x, step)) return 0
    // its length as written in the level it comes from: the denser one for a step coming in, the
    // sparser one for a step going out, and the nearer one for a step in both
    const kind = segs[s][step][0]
    const level = kind === 'add' || (kind === 'on' && x >= 0.5) ? s + 1 : s
    let gap = 1
    while (gap < length && !plays(s, x, (step + gap) % length)) gap++
    return Math.min(spans[level][step], gap)
  }
  const rules = { length, dur }
  pgenCache.set(key, rules)
  return rules
}
// Each step's density is read at its start. A query looks back a whole loop, for held hits that
// started before it.
const pgenPattern = ({ length, dur }, density) => {
  const steps = fastcat(...Array.from({ length }, (_, i) => pure(i))).slow(length / 16)
  const sampled = steps.fmap((i) => (d) => [i, d]).appLeft(reify(density))
  const back = Fraction(length).div(16)
  return new Pattern((state) => {
    const span = state.span
    const haps = []
    for (const hap of sampled.query(state.setSpan(new TimeSpan(span.begin.sub(back), span.end)))) {
      if (!hap.hasOnset()) continue
      const n = dur(...hap.value)
      if (!n) continue
      const whole = new TimeSpan(hap.whole.begin, hap.whole.begin.add(Fraction(n).div(16)))
      const part = whole.intersection(span)
      if (part) haps.push(new Hap(whole, part, 1, hap.context))
    }
    return haps
  })
}
const pgenValue = (x) => (isPattern(x) ? x.__pure : x)
const pgen = (name, density = 0.5, seed = 0) => {
  const n = pgenValue(name), s = pgenValue(seed)
  if (n === undefined || s === undefined)
    return reify(name).fmap((n) => reify(seed).fmap((s) => pgen(n, density, s)).innerJoin()).innerJoin()
  return pgenPattern(pgenRules(n, s), density)
}
define('patterngen', pgen)
define('pgen', pgen)

// increasing the delay increases the feedback as well
register('dly', (amt, x) => {
  amt = reify(amt)
  return x.delay(amt.mul(1.3)).delayfeedback(amt.pow(2)).mask(amt.floor().inv())
})

register('colorparty', (amount, pat) => {
  const colors = ['blue', 'yellow', 'violet', 'green', 'orange', 'cyan', 'magenta', 'white']
  return pat.color(colors.at(Math.floor(amount * colors.length)))
})

// quantize notes to given values: # grab e:f#:c
register('grab', function (scale, pat) {
  // ':' lists in mondo arrive as arrays
  scale = (Array.isArray(scale) ? scale.flat() : [scale]).flatMap((val) =>
    typeof val === 'number' ? val : noteToMidi(val) - 48
  )
  return pat.withHap((hap) => {
    const isObject = typeof hap.value === 'object'
    let note = isObject ? hap.value.n : hap.value
    if (typeof note === 'string') {
      note = noteToMidi(note)
    }
    if (isObject) {
      delete hap.value.n // remove n so it won't cause trouble
    }
    const octave = (note / 12) >> 0
    const transpose = octave * 12
    const goal = note - transpose
    note = scale.reduce((prev, curr) => {
      return Math.abs(curr - goal) < Math.abs(prev - goal) ? curr : prev
    }) + transpose
    return hap.withValue(() => (isObject ? { ...hap.value, note } : note))
  })
})

setDefault('gain', 1)

// multi orbit pan for quad setups etc.: # mpan 3:4 .76
register('mpan', (orbits, amount, pat) => {
  orbits = [orbits].flat()
  const index = Math.round(amount * (orbits.length - 1))
  const orbit = orbits[index]
  const pamt = (amount * orbits.length) % 1
  return pat.orbit(orbit).pan(pamt)
})

// lpf between 0 and 1
register('rlpf', (x, pat) => pat.lpf(pure(x).mul(12).pow(4)))

// hpf between 0 and 1
register('rhpf', (x, pat) => pat.hpf(pure(x).mul(12).pow(4)))

// @title velocity structure @by Switch Angel
register('vstruct', (ipat, pat) => {
  return reify(ipat).outerBind((vel) => {
    return pat.keepif.out(Math.ceil(vel)).velocity(vel)
  })
}, false)

// ---- vocoder key (MIDI CC) --------------------------------------------------------------------------

function key_to_cc_value_for_autotune(key) {
  // waves harmonizer
  const noteMap = new Map([
    ['f#', 0], ['g', 0.1], ['g#', 0.2], ['a', 0.3], ['a#', 0.4], ['b', 0.45],
    ['c', 0.5], ['c#', 0.6], ['d', 0.7], ['d#', 0.8], ['e', 0.9], ['f', 0.97],
  ])
  const normalizedKey = String(key).toLowerCase()
  return noteMap.has(normalizedKey) ? noteMap.get(normalizedKey) : 0
}

function toMajorKey(input) {
  const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
  const SCALE_TO_MAJOR_OFFSET = {
    major: 0,
    minor: 3, // Aeolian → relative major
    phrygian: 3,
    locrian: 1,
    pentatonic: 0,
  }
  // 'e:minor' or ['e', 'minor']
  const [root, scale = 'major'] = Array.isArray(input) ? input : String(input).split(':')
  const noteIndex = Math.max(0, NOTES.indexOf(String(root).toUpperCase()))
  const offset = SCALE_TO_MAJOR_OFFSET[String(scale).toLowerCase()] ?? 0
  return NOTES[(noteIndex + offset) % 12]
}

// Sets the vocoder key CC. MeowMeow sends CCs from lines without s, on the plugin's MIDI output
// (pick the channel with midichan): `$ (voc)` or `$ voc e:minor`.
define('voc', (key) => {
  key = reify(key ?? SCALE)
  const value = key.withValue((v) => key_to_cc_value_for_autotune(toMajorKey(v)))
  return ccn(34).ccv(value)
})

register('voccc', (key, x) => {
  // the CC as its own MIDI line next to the pattern (a line with s plays sound, not MIDI)
  return stack(x, ccn(34).ccv(key_to_cc_value_for_autotune(key)))
})

register('fmtime', (start, length, pat) => {
  const modu = time.mod(length).add(start)
  return pat.fm(modu).fmh(modu)
})

const irando = (ipat) => reify(ipat).fmap(_irand).outerJoin()
const randm = (division) => irand(division).div(division)
function pk(...args) {
  const control = args.length > 2 ? args.pop() : 0
  return pick(args, control)
}
define('pk', pk)

register('acid', (pat) => {
  return pat.s('supersaw')
    .detune(.5)
    .unison(1)
    .lpf(100)
    .lpsustain(0.2).lpd(.2).lpenv(2)
    .lpq(12)
})

// UTF-8 bytes of a string (QuickJS has no TextEncoder)
function utf8Bytes(text) {
  const bytes = []
  for (const ch of String(text)) {
    let c = ch.codePointAt(0)
    if (c < 0x80) bytes.push(c)
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63))
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
  }
  return bytes
}

// transform text input into synthesis! (wavetable parameters left out: dough has no wavetables)
register('stxt', (text, pat) => {
  const RANGE = 'range'
  const SELECTION = 'selection'
  const params = {
    lpf: { type: RANGE, val: [100, 3000] },
    room: { type: RANGE, val: [0, 1] },
    vib: { type: RANGE, val: [0, 16] },
    vibmod: { type: RANGE, val: [0, .3] },
    note: { type: RANGE, transform: (x) => Math.round(x), val: [-12, 8] },
    delay: { type: RANGE, val: [0, 1] },
    delaytime: { type: RANGE, val: [0, .66] },
    delayfeedback: { type: RANGE, val: [0, .6] },
    decay: { type: RANGE, val: [.1, 1] },
    attack: { type: RANGE, val: [0, .1] },
    lpenv: { type: RANGE, val: [0, 8] },
    lpd: { type: RANGE, val: [0, 1] },
    lpa: { type: RANGE, val: [0, .5] },
    detune: { type: RANGE, val: [0, .8] },
    s: { type: SELECTION, val: ['sawtooth', 'supersaw', 'sine', 'triangle', 'pulse', 'square'] },
  }
  const byteArray = utf8Bytes(text)
  const byteSize = 255
  let acc = 0
  Object.keys(params).forEach((key, i) => {
    const { type, transform = (x) => x, val } = params[key]
    let byteVal = byteArray[i % byteArray.length]
    acc += byteVal
    byteVal = (byteVal + acc) % byteSize
    if (type === SELECTION) {
      pat = pat[key](transform(val[byteVal % val.length]))
    } else {
      const min = val.at(0)
      const max = val.at(-1)
      const pTotal = max - min
      const valAdjusted = ((pTotal / byteSize) * byteVal) + min
      pat = pat[key](transform(valAdjusted))
    }
  })
  return pat
})

// Oldschool timestretching function: `s brk # sf 2`
method('sf', function (cycles, segments = 16) {
  cycles = reify(cycles)
  return this.scrub(saw.seg(cycles.mul(segments))).slow(cycles)
    .sustain(1)
})

register('octave', (oct, pat) => {
  const transp = (oct - 3) * 12
  return pat.transpose(transp)
})

// ---- chords -------------------------------------------------------------------------------------------

const chordshapes = [
  [0, 4],              // [0] Power Chord (1-5)
  [0, 2, 4],           // [1] Triad (1-3-5)
  [-7, 0, 2, 4, 7],    // [2] Spread Triad
  [-7, 0, 2, 3, 7],    // [3] Spread Sus4/Triad
  [0, 2, 4, 6],        // [4] 7th Chord
  [0, 2, 3, 6],        // [5] Minor 7th Cluster
  [0, 4, 7, 9],        // [6] Open Triad
  [0, 4, 7, 8],        // [7] Open Suspended Triad
  [0, 4, 6, 9],        // [8] Open 7th
  [0, 2, 6, 9],        // [9] Jazz 10th
  [0, 2, 6, 10],       // [10] 11th Chord
  [0, 2, 4, 6, 8],     // [11] 9th Chord
  [-7, 0, 2, 6, 9],    // [12] Wide 13th
  [0, 4, 7, 9, 13],    // [13] 6/9 Extended
  [0, 4, 8, 9, 13],    // [14] High Tension Extension
  [0, 2, 7, 8, 11],    // [15] High Cluster A
  [0, 2, 8, 9, 11],    // [16] High Cluster B
  [-7, 0, 2, 3, 7],    // [17] Wide Suspended Spread

  // --- EDM / Melodic House / Future Bass ---
  [0, 3, 4],           // [18] Sus2 Stack
  [0, 1, 4],           // [19] Sus4 Stack
  [0, 2, 3, 4],        // [20] Dense Triad Cluster
  [0, 2, 4, 8],        // [21] Add9 Triad
  [0, 2, 4, 9],        // [22] Add9 + 6
  [0, 4, 6, 8],        // [23] Soft Major 9
  [0, 2, 5, 9],        // [24] Dreamy Spread
  [0, 4, 7, 11],       // [25] Ambient Open Stack
  [0, 7, 9, 11],       // [26] Fifth + Upper Cluster
  [0, 2, 7, 11],       // [27] Wide Add9
  [-7, 0, 4, 7],       // [28] Wide Power Chord
  [-7, 0, 4, 6],       // [29] Bass + 7th
  [-7, 0, 2, 9],       // [30] Deep House Voicing
  [-7, 0, 4, 9],       // [31] Festival House
  [-7, 0, 2, 4, 9],    // [32] Progressive Stack
  [-7, 0, 2, 4, 6, 9], // [33] Full Extended House
  [-7, 0, 2, 4, 8],    // [34] Cinematic Minor Feel
  [-7, 0, 3, 7, 10],   // [35] Suspended Bass Spread

  // --- Future Bass / Porter / Illenium style ---
  [0, 2, 4, 8, 11],    // [36] Future Bass Major
  [0, 2, 4, 6, 11],    // [37] Future Bass 11th
  [0, 2, 4, 9, 11],    // [38] Bright Emotional Stack
  [0, 2, 6, 9, 11],    // [39] Lush Extended
  [0, 4, 6, 8, 11],    // [40] Wide Emotional Cluster
  [0, 2, 3, 7, 11],    // [41] Hybrid Cluster
  [0, 1, 4, 8, 11],    // [42] Tension Pad
  [0, 1, 2, 4, 11],    // [43] Massive Cluster
  [0, 2, 4, 5, 9],     // [44] Organic Pad Chord
  [0, 4, 5, 9, 11],    // [45] Shimmer Stack

  // --- Techno / Minimal / Darker voicings ---
  [0, 1, 4, 7],        // [46] Dark Cluster
  [0, 1, 3, 7],        // [47] Minor Cluster
  [0, 4, 5, 7],        // [48] Tight Open Chord
  [0, 5, 7],           // [49] Quartal Stack
  [0, 5, 7, 10],       // [50] Quartal 7th
  [0, 5, 10],          // [51] Hollow Fifth Stack
  [-7, 0, 5, 7],       // [52] Wide Quartal
  [-7, 0, 1, 5],       // [53] Dark Bass Cluster
  [-7, -3, 0, 5],      // [54] Industrial Spread
  [0, 1, 5, 8],        // [55] Acid Tension
  [0, 3, 5, 8],        // [56] Suspended Dark Chord

  // --- Trance / Uplifting / Big room ---
  [0, 2, 4, 7],        // [57] Big Room Add9
  [0, 4, 7, 11, 14],   // [58] Epic Trance Stack
  [-7, 0, 2, 4, 7, 11], // [59] Huge Spread Stack
  [0, 2, 4, 6, 9, 11], // [60] Full Atmospheric
  [0, 7, 11, 14],      // [61] Anthem Lead Stack
  [0, 2, 9, 11, 14],   // [62] Emotional Supersaw
  [-12, 0, 4, 7, 11],  // [63] Cinematic Wide Chord
  [-12, -7, 0, 4, 7],  // [64] Massive Octave Spread

  // --- Experimental / modern electronic ---
  [0, 1, 2],           // [65] Chromatic Cluster
  [0, 1, 2, 4],        // [66] Dense Modern Cluster
  [0, 2, 3, 5, 8],     // [67] Floating Ambience
  [0, 4, 5, 8, 9],     // [68] Unresolved Texture
  [0, 2, 5, 7, 11],    // [69] Quartal Hybrid
  [0, 3, 7, 10, 14],   // [70] Cinematic Minor 9
  [0, 2, 4, 7, 9, 11], // [71] Full Lydian Stack
  [0, 1, 4, 6, 11],    // [72] Tension Wash
  [0, 2, 6, 7, 11],    // [73] Poly Cluster
  [0, 4, 8, 11, 14],   // [74] Bright Modern Extension
]

// chrd <0:2 2:7>: scale degree : chord shape
define('chrd', (c) => {
  return reify(c).outerBind((value) => {
    const [degree, variation = 0] = [value].flat()
    const shape = chordshapes[Math.min(variation, chordshapes.length - 1)]
    return n(stack(...shape)).add(n(degree))
  })
})

// `# notearp <0 3 2 5>`
register(
  'notearp',
  (indices, pat) => pat.arpWith((haps) => reify(indices).fmap((i) => {
    const transpose = Math.trunc(i / haps.length) * 12
    const hap = haps[i % haps.length]
    return hap.withValue((v) => {
      const note = v.note ?? 'C3'
      return { ...v, note: noteToMidi(note) + transpose }
    })
  })),
  false,
)

// ---- scales -----------------------------------------------------------------------------------------

let SCALE = 'e:minor'
// `$ setScale a:minor` (above the lines that use it), or setScale('a:minor') in a js`...` block
define('setScale', (sc) => { SCALE = sc; return silence })

// apply the current scale: `# sc`, or `# sc dorian` to keep the root and change the mode
method('sc', function (mode) {
  let scale = reify(SCALE)
  if (mode != null) {
    mode = reify(mode)
    scale = scale.innerBind((v) => {
      const root = Array.isArray(v) ? v[0] : String(v).split(':')[0]
      return mode.withValue((m) => `${root}:${m}`)
    })
  }
  return this.scale(scale)
})

// n in the current scale: `# nsc <0 2 4> 4`
method('nsc', function (pat = 0, oct = 3) {
  pat = reify(pat)
  return this.set.out(pat.as('n').sc()).octave(oct)
})

// swap one value for another: `# swap bd lt`
register('swap', (find, rep, x) => {
  return x.withValue((v) => (v === find ? rep : v))
})

method('over', function (...inp) {
  return this.set.out(stack(...inp))
})

method('overin', function (...inp) {
  return this.set.in(stack(...inp))
})

register('sb', (prob, cb, pat) => pat.sometimesBy(prob, cb))

register('ifit', (cycles, pat) => {
  return pat.inside(cycles, fit).slow(cycles).clip(1)
})

// Easy arpeggiating: trancearp(notes, restart preset or pattern, rhythm preset or pattern)
// `$ n (trancearp <0:2:6 2:4:8>) # scale g:minor # s sawtooth`
function trancearp(notes, rst = 0, rytm = 0) {
  const rstPresets = [
    'F',
    'B',
    alt([3, 'F'], [3, 'F'], [3, 'F'], [3, 'F'], [2, 'F'], [2, 'F']).fast(16), // <F@3 F@3 F@3 F@3 F@2 F@2>*16
    seq('F', 'B', 'F', 'B'),
    stepcat([3, 'F'], [3, 'B'], [1, 'F'], [1, 'F']),  // F@3 B@3 F F
    stepcat([12, 'F'], [2, 'F'], [2, 'F']),           // F@12 F@2 F@2
  ]
  const rytmPresets = [
    pure(1).fast(16),                                    // x!16
    alt(1, [2, 1], 1, 1, 1, 1, 1).fast(16),              // <1 1 _ 1 1 1 1 1>*16
    alt(1, [2, 1], 1, [2, 1], 1, [2, 1], 1, [2, 1], 1, 1, 1, 1).fast(16), // <1 1@2 1 1@2 ...>*16
  ]
  // a number (or, from mondo, a pattern of numbers) picks a preset
  const preset = (x, presets) => typeof x == 'number'
    ? reify(presets[((x % presets.length) + presets.length) % presets.length])
    : reify(x).innerBind((v) => typeof v == 'number' ? reify(presets[((v % presets.length) + presets.length) % presets.length]) : pure(v))
  rst = preset(rst, rstPresets)
  rytm = preset(rytm, rytmPresets)
  const pats = {
    F: run(16),         // <0 1 ... 15>*16
    B: run(16).rev(),   // <15 14 ... 0>*16
  }
  return pickmod(reify(notes), pickRestart(pats, rst)).struct(rytm)
}
define('trancearp', trancearp)

// ---- effects ------------------------------------------------------------------------------------------

// for number patterns: `# gain (sine # min .2 # max .8)`
register('min', (min, pat) => pat.withValue((v) => (v > min ? v : min)))
register('max', (max, pat) => pat.withValue((v) => (v < max ? v : max)))

// more reverb (dough has no dry control, so only the reverb part of the Strudel version)
register('flood', (amt, pat) => {
  return pat.room(reify(amt).mul(1.1))
})

// ---- sounds -------------------------------------------------------------------------------------------

// rolling snare build thing: `$ (roll)` or `$ roll 2`
define('roll', (index = 0) => {
  index = reify(index)
  return stack(
    s('dsd').n(1).vstruct(pk(
      cat(1, 0, 0, 0).fast(16),                  // <1 0 0 0>*16
      cat(1, 0, 0, 1, 0, 0, 1, 0).fast(16),      // <1 0 0 1 0 0 1 0>*16
      cat(1, 0, 1, 0).fast(16),                  // <1 0 1 0>*16
      pure(1).fast(16),                          // <1>*16
      index)),
    s('dsd').vstruct(cat(.6, .6, .6, .5).fast(16)).dec(.3)
  ).pg(.8)
})

define('noisehat', (seg = 16, modu = tri, speed = 4, min = .05, max = .12) => s('white').seg(seg).dec(reify(modu).fast(speed).range(min, max)))
define('zap', (amount = .8, speed = .1, note = 'c3') => s('sine').penv(reify(amount).mul(120)).note(note).pdec(speed).dec(speed).o(8))

// bstab:1:.6, supersaw:1:.6, white:0:.3
define('roller2', (acidenv = .5) => {
  return stack(
    s('bstab').n(1).gain(.6),
    s('supersaw').n(1).gain(.6),
    s('white').n(0).gain(.3),
  ).detune(rand)
    .begin(cat(0, .02).slow(4)).room(.5).acidenv(acidenv).lpq(0)
    .sustain(.45).dec(.2).pg(.7)
})

// ---- Glossing's functions <3 (https://codeberg.org/glossing/Strudel_Scripts) ---------------------

/* Similar to set.mix but won't write over values that `vals` does not contain: Elektron-style
   parameter locks that also set the rhythm. */
register(
  'up',
  (vals, pat) =>
    pat
      .withValue(
        (v) => (vNew) => {
          const vUp = Object.fromEntries(
            Object.entries(vNew).filter(([_, val]) => val !== undefined)
          )
          return { ...v, ...vUp }
        }
      )
      .appBoth(vals),
  false,
)

/* Runs a function when a control matches a value: only the kicks trigger the sidechain
   js`define('kickduck', (pat) => pat.filtval('s', 'bd', (x) => x.duck(2)))` */
register('filtval', (key, val, func, pat) => {
  return pat.when(
    pat.fmap((v) => v[key] === val),
    func,
  )
})

/* `# glitch rand` destroys your patterns :p <3 */
register('glitch', (amt, pat) => {
  return pat.fmap((v) => {
    const keys = Object.keys(v)
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]
      if (['orbit', 'duckorbit'].includes(k)) continue
      const r = 2 * Math.random() - 1
      const val = v[k]
      const isNumber = typeof val === 'number'
      if (k === 'note' && !isNumber) {
        const midi = noteToMidi(val)
        v[k] = Math.round(Math.max(midi * (1 + amt * 0.5 * Math.random()), 24))
      } else if (isNumber) {
        v[k] *= 1 + r * amt
      }
    }
    return v
  })
})

/* Square ⬜️. Useful for making knobs / sliders feel smoother */
register('sq', (pat) => pat.fmap((v) => v * v))

/* Strums chords: `$ note [a1,c2,e3,g4] # s sawtooth # strum .08` */
register('strum', (amt, pat) => {
  return pat
    .collect()
    .withHaps((haps) => {
      return flatten(
        haps.map((hap) => {
          const collected = hap.value
          if (collected.length <= 1) {
            return collected // (the Strudel version returns an undefined `group` here)
          }
          const l = collected.length - 1
          return collected.map((one, idx) => {
            const offset = amt * (2 * idx / l - 1)
            return one.withSpan((span) => span.withTime((t) => t + offset))
          })
        })
      )
    })
})

/* Moves hits off the grid and adds velocity variation: `# humanize .03` */
register('humanize', (amt, pat) => {
  const amtC = clamp(amt, 0, 1)
  return pat.withHaps((haps) => {
    return haps.map((hap) => {
      const offset = 0.1 * amtC * (2 * Math.random() - 1)
      return hap.withSpan((span) => span.withTime((t) => t + offset))
    })
  }).withValue((v) => ({ ...v, velocity: (v.velocity ?? 1) + 0.5 * amtC * (2 * Math.random() - 1) }))
})
