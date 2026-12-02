'use client';

import { Fragment, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { documentEvaluationTotals, type getStatistics } from '@/app/lib/evaluation';

type Statistics = ReturnType<typeof getStatistics>;
type ReportDetailProps = { statistics: Statistics; allMonths?: boolean };
type ReportCase = Statistics['cases'][number];
type PrintRank = 'first' | 'last' | 'both';
const rankLabels = { first: '1위', last: '최하위', both: '1위·최하위' };
const casesPerGroup = 3;

function chunks<T>(items: T[], size: number) {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

function printRanks(item: ReportCase) {
  const ranks = new Map<string, PrintRank>();
  if (!item.rankingFinalized) return ranks;
  const compared = item.comparisons.filter(method => typeof method.rank === 'number' || method.rank === 'unranked');
  const first = compared.find(method => method.rank === 1);
  if (!first) return ranks;
  ranks.set(first.baseMethodId, 'first');
  // A finalized ranking records places 1–3. A sole remaining entry is necessarily fourth.
  const last = compared.length <= 3 ? compared.find(method => method.rank === compared.length)
    : compared.length === 4 ? compared.find(method => method.rank === 'unranked') : undefined;
  if (last) ranks.set(last.baseMethodId, first.baseMethodId === last.baseMethodId ? 'both' : 'last');
  return ranks;
}

function groupPublishedDocuments(statistics: Statistics) {
  const byCase = new Map<string, Map<string, Statistics['rows']>>();
  for (const row of statistics.rows) {
    let methods = byCase.get(row.caseId);
    if (!methods) {
      methods = new Map<string, Statistics['rows']>();
      byCase.set(row.caseId, methods);
    }
    const documents = methods.get(row.baseMethodId);
    if (documents) documents.push(row);
    else methods.set(row.baseMethodId, [row]);
  }
  return byCase;
}

export default function OperationReportDetails(props: ReportDetailProps) {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const beforePrint = () => flushSync(() => setPrinting(true));
    const afterPrint = () => setPrinting(false);
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    return () => {
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', afterPrint);
    };
  }, []);
  return printing ? <OperationReportDetailTable {...props} /> : null;
}

export function OperationReportDetailTable({ statistics, allMonths = false }: ReportDetailProps) {
  const published = groupPublishedDocuments(statistics);
  const usedMethods = statistics.methods.filter(method => method.kind === 'ai' && method.documents > 0);
  const panels = usedMethods.length ? chunks(usedMethods, 3) : [[null]];
  const baseline = statistics.methods.find(method => method.kind === 'baseline');
  const byExaminer = new Map<string, ReportCase[]>();
  for (const item of [...statistics.cases].sort((a, b) =>
    a.monthId.localeCompare(b.monthId) || a.applicationNumber.localeCompare(b.applicationNumber) || a.id.localeCompare(b.id))) {
    const cases = byExaminer.get(item.examinerId);
    if (cases) cases.push(item);
    else byExaminer.set(item.examinerId, [item]);
  }
  const examiners = [...byExaminer.values()].sort(([a], [b]) =>
    a.examinerName.localeCompare(b.examinerName, 'ko') || a.examinerId.localeCompare(b.examinerId));

  return <>{panels.map((panel, panelIndex) => <table className="adm-report-details" key={panelIndex}>
    <caption className={panels.length > 1 ? 'adm-report-panel-caption' : 'sr-only'}>
      심사관별 출원번호 및 AI 종류별 문헌 평가{panels.length > 1 && ` (${panelIndex + 1}/${panels.length})`}
    </caption>
    <colgroup>
      <col className="adm-report-examiner-col" /><col className="adm-report-case-col" />
      <col span={panel.length * 2 + 2} />
    </colgroup>
    <thead>
      <tr>
        <th scope="col" rowSpan={3}>심사관</th><th scope="col" rowSpan={3}>사례</th>
        <th scope="colgroup" colSpan={panel.length * 2}>AI별 평가</th>
        <th scope="colgroup" colSpan={2} rowSpan={2}>출원 전체</th>
      </tr>
      <tr>{panel.map(method => <th key={method?.id ?? 'empty'} colSpan={2} scope="colgroup">{method?.name ?? '공개 결과 없음'}</th>)}</tr>
      <tr>
        {panel.map(method => <Fragment key={method?.id ?? 'empty'}><th scope="col">인용여부</th><th scope="col">평균점수</th></Fragment>)}
        <th scope="col">인용여부</th><th scope="col">평균점수</th>
      </tr>
    </thead>
    {examiners.map(cases => chunks(cases, casesPerGroup).map((group, groupIndex) =>
      <tbody key={group[0].id}>{group.map((item, rowIndex) => {
        const ranks = printRanks(item);
        const baselineRank = baseline && ranks.get(baseline.id);
        return <tr key={item.id}>
          {rowIndex === 0 && <th className="adm-report-examiner" scope="rowgroup" rowSpan={group.length}>
            {item.examinerName}{item.division && <><br /><small>{item.division}</small></>}
          </th>}
          <th className="adm-report-case" scope="row">
            사례{groupIndex * casesPerGroup + rowIndex + 1}<br /><small>{item.applicationNumber}</small>
            {allMonths && <><br /><small>{item.monthId}</small></>}
            {baselineRank && <small className={`adm-report-rank-label adm-rank-${baselineRank}`}>선행기술조사 {rankLabels[baselineRank]}</small>}
          </th>
          {panel.map(method => {
            const documents = method && published.get(item.id)?.get(method.id);
            const totals = documents && documentEvaluationTotals(documents);
            const rank = method && ranks.get(method.id);
            const rankClass = rank ? `adm-rank-${rank}` : undefined;
            return <Fragment key={method?.id ?? 'empty'}>
              <td className={rankClass}>{totals ? `${totals.citedCount}/${totals.documentCount}` : '—'}
                {rank && <small className="adm-report-rank-label">{rankLabels[rank]}</small>}
              </td>
              <td className={rankClass}>{totals?.averageScore?.toFixed(2) ?? '—'}</td>
            </Fragment>;
          })}
          <td>{item.citedCount}/{item.documentCount}</td><td>{item.averageScore?.toFixed(2) ?? '—'}</td>
        </tr>;
      })}</tbody>))}
    {!examiners.length && <tbody><tr><td colSpan={4 + panel.length * 2}>선택한 범위에 선정 확정된 출원이 없습니다.</td></tr></tbody>}
  </table>)}</>;
}
