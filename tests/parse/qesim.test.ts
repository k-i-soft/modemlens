import { describe, expect, test } from 'vitest';
import { parseResponse } from '../../src/parse';
import { redactReport } from '../../src/report/export';
import type { ScanReport } from '../../src/scan/scanner';
import { buildDashboard } from '../../src/ui/dashboard';

const EID = '89000000000000000000000000000017';
const ok = (lines: string[]) => ({ command: '', lines, status: 'ok' as const, raw: '', durationMs: 1 });
const parse = (lines: string[]) =>
  Object.fromEntries(parseResponse('qesim', ok(lines))!.map((f) => [f.key, f.value]));

// As a real RM520N-GL answers the test form.
const TEST_ANSWER = [
  '+QESIM: "lpa_enable",(0-1)', '+QESIM: "profile_brief"', '+QESIM: "profile_detail",(1-8)', '+QESIM: "eid"',
  '+QESIM: "delete_profile",(1-8)', '+QESIM: "nickname",(1-8),<nickname>', '+QESIM: "def_svr_addr",<address>',
  '+QESIM: "disable_profile",(1-8)', '+QESIM: "enable_profile",(1-8)',
];

function report(eidLines: string[]): ScanReport {
  return {
    startedAt: '2026-12-14T10:00:00Z',
    items: [
      { id: 'qesim-test', command: 'AT+QESIM=?', category: 'sim', phase: 'auto', parser: 'qesim', state: 'done', response: ok(TEST_ANSWER) },
      { id: 'qesim-eid', command: 'AT+QESIM="eid"', category: 'sim', phase: 'auto', parser: 'qesim', state: 'done', response: ok(eidLines) },
    ],
    commandList: [],
  } as unknown as ScanReport;
}

describe('built-in eSIM', () => {
  test('the test form lists the eSIM commands the firmware knows', () => {
    expect(parse(TEST_ANSWER)).toEqual({
      esim_commands: 'lpa_enable, profile_brief, profile_detail, eid, delete_profile, nickname, def_svr_addr, disable_profile, enable_profile',
    });
  });

  test('the EID, quoted or not', () => {
    expect(parse([`+QESIM: "eid",${EID}`])).toEqual({ esim_eid: EID });
    expect(parse([`+QESIM: "eid","${EID}"`])).toEqual({ esim_eid: EID });
    expect(parseResponse('qesim', ok([`+QESIM: "eid",${EID}`]))![0].sensitive).toBe('eid');
  });

  test('an error code or an empty EID is no EID', () => {
    expect(parse(['+QESIM: "eid",8500000A'])).toEqual({ esim_commands: 'eid' });
    expect(parse(['+QESIM: "eid",'])).toEqual({ esim_commands: 'eid' });
  });

  test('the SIM panel shows it, and hides it with the identifiers', () => {
    expect(buildDashboard(report([`+QESIM: "eid",${EID}`])).sim.eid).toBe(EID);
    expect(buildDashboard(report([`+QESIM: "eid",${EID}`]), { hideIdentifiers: true }).sim.eid).not.toContain('0017');
    expect(buildDashboard(report([])).sim.eid).toBeUndefined();
  });

  test('a shared export never holds the EID', () => {
    const text = JSON.stringify(redactReport(report([`+QESIM: "eid",${EID}`])));
    expect(text).not.toContain(EID);
    expect(text).not.toContain('0000017');
    expect(text).toContain('profile_brief');
  });
});
