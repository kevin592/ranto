import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/locale.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const store = () => { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v) } }
function environment({ fetch = async () => ({ ok: true, json: async () => ({ country: 'TH' }) }), language = 'ja-JP', storageBlocked = false } = {}) {
  const storage = () => { throw new Error('Storage blocked') }
  const sandbox = { exports: {}, navigator: { language }, localStorage: storageBlocked ? { getItem: storage, setItem: storage } : store(), sessionStorage: store(), fetch, AbortController, setTimeout, clearTimeout }
  vm.runInNewContext(compiled, sandbox)
  return { api: sandbox.exports, sandbox }
}

test('country mapping covers four languages and rejects malformed responses', () => {
  const { api } = environment()
  for (const [country,locale] of [['TH','th'],['JP','ja'],['CN','zh'],['HK','zh'],['MO','zh'],['TW','zh'],['SG','en'],['US','en']]) assert.equal(api.countryToLocale(country),locale)
  for (const country of [null,undefined,42,'','Japan','th']) assert.equal(api.countryToLocale(country),null)
})

test('saved choice wins without any network request', async () => {
  const { api } = environment({ fetch: () => { throw new Error('Must not fetch') } })
  api.saveLocale('zh')
  assert.equal(api.detectLocale(),'zh')
  assert.equal(await api.resolveRegionLocale(),'zh')
})

test('IP result deduplicates calls, caches language only, and never saves a manual preference', async () => {
  let calls = 0
  const { api, sandbox } = environment({ fetch: async (url, options) => {
    calls++
    assert.equal(url,'https://api.country.is/')
    assert.equal(options.credentials,'omit')
    assert.equal(options.referrerPolicy,'no-referrer')
    return { ok: true, json: async () => ({ country: 'TH', ip: '192.0.2.1' }) }
  } })
  assert.equal(api.detectLocale(),'ja')
  const results = await Promise.all([api.resolveRegionLocale(),api.resolveRegionLocale()])
  assert.deepEqual(results,['th','th'])
  assert.equal(await api.resolveRegionLocale(),'th')
  assert.equal(calls,1)
  assert.equal(api.detectLocale(),'th')
  assert.equal(api.savedLocale(),null)
  assert.ok(!sandbox.sessionStorage.getItem('ranto-region-language-v1').includes('192.0.2.1'))
  api.saveLocale('en')
  assert.equal(await api.resolveRegionLocale(),'en')
})

test('expired cache is renewed and invalid saved choice is ignored', async () => {
  const { api, sandbox } = environment()
  sandbox.localStorage.setItem('ranto-global-lang','xx')
  sandbox.sessionStorage.setItem('ranto-region-language-v1',JSON.stringify({ locale:'zh',expires:Date.now()-1 }))
  assert.equal(api.detectLocale(),'ja')
  assert.equal(await api.resolveRegionLocale(),'th')
})

test('network, HTTP, malformed JSON and country failures keep browser fallback and cache failure briefly', async () => {
  for (const fetch of [async()=>{throw new Error('Offline')},async()=>({ok:false}),async()=>({ok:true,json:async()=>{throw new Error('JSON')}}),async()=>({ok:true,json:async()=>({country:null})})]) {
    const { api, sandbox } = environment({ fetch })
    assert.equal(await api.resolveRegionLocale(),null)
    assert.equal(api.detectLocale(),'ja')
    const cache = JSON.parse(sandbox.sessionStorage.getItem('ranto-region-language-v1'))
    assert.ok(cache.expires <= Date.now()+300000)
  }
})

test('slow provider is aborted without preventing the browser-language fallback', async () => {
  let aborted = false
  const { api } = environment({ fetch: (_, { signal }) => new Promise((_, reject) => signal.addEventListener('abort',()=>{aborted=true;reject(new Error('Aborted'))})) })
  assert.equal(await api.resolveRegionLocale(),null)
  assert.equal(aborted,true)
  assert.equal(api.detectLocale(),'ja')
})

test('manual selection survives a late IP response even with storage blocked', async () => {
  let release
  const { api } = environment({ storageBlocked:true, fetch: () => new Promise(resolve=>{release=resolve}) })
  const hookSource = await readFile(new URL('../src/components/bits.tsx',import.meta.url),'utf8')
  const hooks = ts.transpileModule(hookSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  let state
  const effects=[]
  const react={useState:init=>{state=init();return [state,value=>{state=value}]},useRef:value=>({current:value}),useEffect:fn=>effects.push(fn)}
  const sandbox={exports:{},require:name=>name==='react'?react:name==='../lib/locale'?api:{copy:{ja:{}}}}
  vm.runInNewContext(hooks,sandbox)
  const hook=sandbox.exports.useCopy()
  const cleanup=effects[0]()
  hook.setLocale('zh')
  release({ok:true,json:async()=>({country:'TH'})})
  await new Promise(resolve=>setTimeout(resolve,0))
  assert.equal(state,'zh')
  cleanup()
})
