import {test,expect} from '@playwright/test';
import {validate} from '../lib/contract.mjs';
test('fixture HTTP envelopes carry schema-valid state and explicit non-runtime scope',async({request})=>{
  for(const name of ['new-session','running','review','complete','dropout-hour-48','pm-completed','cm-completed']) {
    const r=await request.get(`/responses/${name}`);expect(r.ok()).toBe(true);
    expect(r.headers()['x-evidence-scope']).toBe('synthetic-contract-only');
    validate('Session',(await r.json()).data);
  }
  for(const [name,status,code] of [['stale',409,'SC_MATCHPPO_STALE'],['shift_overflow',422,'INVALID_ASSIGNMENTS'],['timeout',504,'SC_MATCHPPO_TIMEOUT']]) {
    const r=await request.get(`/responses/${name}`);expect(r.status()).toBe(status);expect((await r.json()).error.code).toBe(code);
  }
});
test('fixture viewer renders 24 machines, REVIEW, dropout and null readings',async({page})=>{
  await page.goto('/');await expect(page.getByText(/SYNTHETIC CONTRACT DATA/)).toBeVisible();
  const table=page.getByRole('table',{name:'Machine observations'});
  await expect(table.locator('tbody tr')).toHaveCount(24);
  await page.getByLabel('Fixture',{exact:true}).selectOption('review');
  await expect(page.getByRole('heading',{name:'REVIEW',exact:true})).toBeVisible();
  await page.getByLabel('Fixture',{exact:true}).selectOption('dropout-hour-48');
  await expect(page.locator('#identity')).toContainText('hour 48');
  await expect(table.locator('tbody tr').filter({hasText:'DROPOUT'})).toHaveCount(8);
  await expect(table.getByText('Not available',{exact:true})).toHaveCount(20);
});
test('fixture viewer displays a stale outcome without issuing writes',async({page})=>{
  const writes=[];page.on('request',r=>{if(r.method()!=='GET')writes.push(r.method());});
  await page.goto('/');await page.getByLabel('Fixture',{exact:true}).selectOption('proposal-stale');
  await expect(page.getByRole('alert')).toHaveText('PROPOSAL_MISMATCH');expect(writes).toEqual([]);
});
