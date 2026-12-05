/* SPDX-License-Identifier: Unlicense
 * Statistik: Session-, Tages- und Zeitraum-Kennzahlen.
 * AHI = (OA + CA + A + H) / Stunden. Für Tage mit STR wird wie im Gerät maskDuration verwendet
 * (damit wird STR "ahi" exakt reproduziert, das dient als Selbsttest).
 * Druck/Leck/Volumen kommen aus den Atemzügen (BBB), sonst aus STR.
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const U = RM.util;

  const AHI_CODES = ['OA', 'CA', 'A', 'H'];
  const BREATH_STATS = {
    Leak: 'leak', TiVol: 'tv', MinVol: 'mv', RR: 'rr', EPAP: 'epap', IPAP: 'ipap', PS: 'ps',
    Ti: 'ti', TE: 'te', IE: 'ie', AMV: 'va',
  };
  const QS = [0.05, 0.5, 0.95];

  function countEvents(events) {
    const counts = {}, durations = {};
    for (const e of events) {
      counts[e.code] = (counts[e.code] || 0) + 1;
      durations[e.code] = (durations[e.code] || 0) + (e.durationS || 0);
    }
    return { counts, durations };
  }
  const ahiCount = counts => AHI_CODES.reduce((t, c) => t + (counts[c] || 0), 0);

  function breathQuantiles(list) {
    const out = {};
    for (const [col, key] of Object.entries(BREATH_STATS)) {
      const parts = list.map(b => b?.cols[col]).filter(Boolean);
      if (!parts.length) continue;
      const total = parts.reduce((t, a) => t + a.length, 0);
      const all = new Float32Array(total);
      let o = 0;
      for (const p of parts) { all.set(p, o); o += p.length; }
      const q = U.quantiles(all, QS);
      if (q.n) out[key] = { p05: q[0.05], median: q[0.5], p95: q[0.95], max: q.max, min: q.min, n: q.n };
    }
    let trig = 0, cyc = 0, n = 0;
    for (const b of list) {
      if (!b?.cols.Trig) continue;
      for (let i = 0; i < b.n; i++) { n++; if (b.cols.Trig[i] === 1) trig++; if (b.cols.Cycle?.[i] === 1) cyc++; }
    }
    if (n) { out.spontTrigger = 100 * trig / n; out.spontCycle = 100 * cyc / n; out.breaths = n; }
    return out;
  }

  function sessionStats(s) {
    const { counts, durations } = countEvents(s.events);
    const h = s.durationS / 3600;
    return {
      hours: h, counts, durations,
      ahi: h > 0 ? ahiCount(counts) / h : null,
      ai: h > 0 ? ((counts.OA || 0) + (counts.CA || 0) + (counts.A || 0)) / h : null,
      breath: s.breaths ? breathQuantiles([s.breaths]) : {},
    };
  }

  function dayStats(day, excluded = []) {
    const sessions = day.sessions.filter(s => !excluded.includes(s.id));
    const str = day.str;
    const m = str?.metrics || {};
    const sessionUsageS = U.sum(sessions.map(s => s.durationS));
    const strUsed = str && str.used;
    const usageS = strUsed ? str.usageS : sessionUsageS;
    const all = sessions.flatMap(s => s.events);
    const { counts, durations } = countEvents(all);
    const detail = sessions.length > 0;
    // Bezugszeit für AHI aus Ereignissen: wie Gerät (maskDuration) wenn alle Sessions des Tages enthalten
    const allIncluded = sessions.length === day.sessions.length;
    const refH = (strUsed && allIncluded ? str.usageS : sessionUsageS) / 3600;
    const ahiCalc = detail && refH > 0 ? ahiCount(counts) / refH : null;
    const aiCalc = detail && refH > 0 ? ((counts.OA || 0) + (counts.CA || 0) + (counts.A || 0)) / refH : null;
    const breath = detail ? breathQuantiles(sessions.map(s => s.breaths)) : {};
    const pick = (b, strMed, str95) => b ? { median: b.median, p95: b.p95, max: b.max, src: 'BBB' }
      : (strMed != null || str95 != null) ? { median: strMed, p95: str95, max: null, src: 'STR' } : null;

    const st = {
      day: day.key, detail, sessions: sessions.length, used: usageS > 0,
      usageS, sessionUsageS, strUsageS: strUsed ? str.usageS : null,
      ahi: strUsed && allIncluded && m.ahi != null ? m.ahi : ahiCalc,
      ai: strUsed && allIncluded && m.ai != null ? m.ai : aiCalc,
      ahiStr: strUsed ? m.ahi : null, aiStr: strUsed ? m.ai : null,
      ahiCalc, aiCalc,
      counts, durations,
      ipap: pick(breath.ipap, m.ippMedian, m.ipp95),
      epap: pick(breath.epap, m.eppMedian, m.epp95),
      ps: pick(breath.ps, m.psMedian, m.ps95),
      leak: pick(breath.leak, m.leakMedian, m.leak95),
      tv: pick(breath.tv, m.tvMedian, m.tv95),
      mv: pick(breath.mv, m.mvMedian, m.mv95),
      va: pick(breath.va, m.vaMedian, m.va95),
      rr: pick(breath.rr, m.rrMedian, m.rr95),
      ti: pick(breath.ti, m.tiMedian, m.ti95),
      ie: pick(breath.ie, m.ieMedian, m.ie95),
      spontTrigger: breath.spontTrigger ?? (strUsed ? m.triggerRatioSpont : null),
      spontCycle: breath.spontCycle ?? (strUsed ? m.cycleRatioSpont : null),
      breaths: breath.breaths || 0,
      mode: str?.modeLabel ?? null,
      mask: str?.maskLabel ?? null,
      maskEvents: strUsed ? m.numberOfMaskEvent : null,
    };
    if (st.ahi != null) st.hi = Math.max(0, st.ahi - (st.ai || 0));
    // Selbsttest (nur wenn Detaildaten + STR vorhanden, alle Sessions aktiv)
    if (detail && strUsed && allIncluded && m.ahi != null && ahiCalc != null) {
      st.selfTest = { ahiStr: m.ahi, ahiCalc, ok: Math.abs(ahiCalc - m.ahi) < 0.15 };
    }
    return st;
  }

  function rangeStats(dayStatsList) {
    const used = dayStatsList.filter(d => d.used);
    const totalUsage = U.sum(used.map(d => d.usageS));
    const withAhi = used.filter(d => d.ahi != null);
    const wSum = U.sum(withAhi.map(d => d.usageS));
    const wavg = (f, list) => { const l = list.filter(d => f(d) != null); const w = U.sum(l.map(d => d.usageS)); return w ? U.sum(l.map(d => f(d) * d.usageS)) / w : null; };
    const med = f => U.median(used.map(f).filter(v => v != null));
    const counts = {};
    for (const d of dayStatsList) for (const [k, v] of Object.entries(d.counts)) counts[k] = (counts[k] || 0) + v;
    return {
      days: dayStatsList.length,
      daysUsed: used.length,
      daysOver4h: used.filter(d => d.usageS >= 4 * 3600).length,
      compliancePct: dayStatsList.length ? 100 * used.filter(d => d.usageS >= 4 * 3600).length / dayStatsList.length : null,
      totalUsageS: totalUsage,
      avgUsageAllS: dayStatsList.length ? totalUsage / dayStatsList.length : null,
      avgUsageUsedS: used.length ? totalUsage / used.length : null,
      ahi: wSum ? wavg(d => d.ahi, withAhi) : null,
      ai: wavg(d => d.ai, withAhi),
      ahiMax: withAhi.length ? Math.max(...withAhi.map(d => d.ahi)) : null,
      leakMedian: med(d => d.leak?.median), leak95: med(d => d.leak?.p95),
      ipapMedian: med(d => d.ipap?.median), ipap95: med(d => d.ipap?.p95),
      epapMedian: med(d => d.epap?.median), epap95: med(d => d.epap?.p95),
      tvMedian: med(d => d.tv?.median), mvMedian: med(d => d.mv?.median), rrMedian: med(d => d.rr?.median),
      detailDays: dayStatsList.filter(d => d.detail).length,
      counts,
    };
  }

  /** Nach dem Laden: Statistiken an Sessions und Tage hängen */
  function annotate(M) {
    for (const s of M.sessions) s.stats = sessionStats(s);
    for (const d of M.days.values()) d.stats = dayStats(d);
    const tests = [...M.days.values()].map(d => d.stats.selfTest).filter(Boolean);
    M.selfTest = { days: tests.length, ok: tests.filter(t => t.ok).length };
    if (tests.length && M.selfTest.ok < tests.length) {
      M.warnings.push({ level: 'warn', file: 'STR.edf', msg: 'AHI-Selbsttest: {a} von {b} Tagen weichen von der Geräteberechnung ab', params: { a: tests.length - M.selfTest.ok, b: tests.length } });
    }
  }

  RM.analytics.stats = { sessionStats, dayStats, rangeStats, annotate, AHI_CODES, countEvents };
})(typeof globalThis !== 'undefined' ? globalThis : window);
