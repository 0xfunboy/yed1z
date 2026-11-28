import test from 'node:test';
import assert from 'node:assert/strict';
import type { Catalog } from '../src/catalog.ts';
import type { User } from '../src/contracts.ts';
import { routingInput, routingPreferences } from '../src/request-policy.ts';

const member: User = { id: 'member', name: 'Member', role: 'member', createdAt: '2026-11-17T00:00:00.000Z' };
const catalog = { models: () => [{ id: 'visible-route' }] } as unknown as Catalog;

test('shared project defaults cannot authorize private fallback routes or prevent a member chat', () => {
  const inherited = { strategy: 'auto' as const, fallbackRouteIds: ['private-owner-route', 'visible-route'], maxWaitMs: 1000 };
  assert.deepEqual(routingPreferences(member, catalog, undefined, inherited), { strategy: 'auto', fallbackRouteIds: ['visible-route'], maxWaitMs: 1000 });
  assert.deepEqual(routingPreferences(member, catalog, { strategy: 'pinned' }, inherited), { strategy: 'pinned', fallbackRouteIds: ['visible-route'], maxWaitMs: 1000 });
  assert.deepEqual(inherited.fallbackRouteIds, ['private-owner-route', 'visible-route']);
});

test('explicit inaccessible routing alternatives remain an error and an empty pool removes inherited alternatives', () => {
  assert.throws(() => routingPreferences(member, catalog, { fallbackRouteIds: ['private-owner-route'] }), { status: 404, code: 'NOT_FOUND' });
  assert.deepEqual(routingPreferences(member, catalog, { fallbackRouteIds: [] }, { strategy: 'auto', fallbackRouteIds: ['visible-route'] }), { strategy: 'auto', fallbackRouteIds: [] });
});

test('routing optimization preserves explicit estimates and rejects malformed quality or token budgets',()=>{
  const preferences={strategy:'auto',fallbackRouteIds:[],optimization:'least-cost',inputTokensEstimate:1000,outputTokensEstimate:500,minimumQualityTier:3};
  assert.deepEqual(routingPreferences(member,catalog,preferences),preferences);
  assert.throws(()=>routingPreferences(member,catalog,{optimization:'cheapest-whatever'}),{code:'ROUTING'});
  assert.throws(()=>routingPreferences(member,catalog,{minimumQualityTier:11}));
  assert.throws(()=>routingPreferences(member,catalog,{inputTokensEstimate:-1}));
});

test('explicit clearing survives HTTP validation and removes inherited optional routing preferences', () => {
  const saved = {strategy:'auto' as const,fallbackRouteIds:[],maxWaitMs:120000,minimumQualityTier:8,
    optimization:'least-cost' as const,inputTokensEstimate:8000,outputTokensEstimate:3000};
  const wire = {maxWaitMs:null,minimumQualityTier:null,optimization:null,inputTokensEstimate:null,outputTokensEstimate:null};
  const parsed = routingInput(member,catalog,wire);
  assert.equal(parsed.maxWaitMs,null);
  assert.deepEqual(routingPreferences(member,catalog,parsed,saved),{strategy:'auto',fallbackRouteIds:[]});
  assert.equal(routingPreferences(member,catalog,{},saved).maxWaitMs,120000);
  assert.equal(routingPreferences(member,catalog,{maxWaitMs:0},saved).maxWaitMs,0);
});

test('a partial wire reset preserves pinned, same-model and explicit authorized fallback policies', () => {
  const preferences = [
    {strategy:'pinned' as const,fallbackRouteIds:[],maxWaitMs:9000},
    {strategy:'auto' as const,accountSelection:'same-model' as const,fallbackRouteIds:[],maxWaitMs:9000},
    {strategy:'auto' as const,fallbackRouteIds:['visible-route'],optimization:'least-cost' as const,maxWaitMs:9000}
  ];
  const partial = routingInput(member,catalog,{maxWaitMs:null});
  assert.deepEqual(partial,{maxWaitMs:null});
  for (const saved of preferences) {
    const {maxWaitMs: _wait,...expected} = saved;
    assert.deepEqual(routingPreferences(member,catalog,partial,saved),expected);
    assert.deepEqual(routingPreferences(member,catalog,routingInput(member,catalog,{}),saved),saved);
  }
});
