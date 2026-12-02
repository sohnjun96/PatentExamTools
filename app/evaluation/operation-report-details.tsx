'use client';

import { Fragment, useEffect, useState, type CSSProperties } from 'react';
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

function aiPrintRanks(item: ReportCase) {
  const ranks = new Map<string, PrintRank>();
  if (!item.rankingFinalized) return ranks;
  // The examiner orders the first three submissions. All remaining submissions share an unordered band.
  const bands = Array.from({ length: 4 }, () => new Set<string>());
  const methods = new Set<string>();
  for (const { kind, rank, baseMethodId } of item.comparisons) {
    if (kind !== 'ai' || (typeof rank !== 'number' && rank !== 'unranked')) continue;
    bands[rank === 'unranked' ? 3 : rank - 1].add(baseMethodId);
    methods.add(baseMethodId);
  }
  if (methods.size < 2) return ranks;
  const ordered = bands.filter(band => band.size > 0);
  const uniqueMethod = (band: Set<string>) => band.size === 1 ? [...band][0] : undefined;
  const first = uniqueMethod(ordered[0]);
  const last = uniqueMethod(ordered[ordered.length - 1]);
  if (first) ranks.set(first, 'first');
  if (last) ranks.set(last, first === last ? 'both' : 'last');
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
  const methodColumns = usedMethods.length ? usedMethods : [null];
  const byExaminer = new Map<string, ReportCase[]>();
  for (const item of [...statistics.cases].sort((a, b) =>
    a.monthId.localeCompare(b.monthId) || a.applicationNumber.localeCompare(b.applicationNumber) || a.id.localeCompare(b.id))) {
    const cases = byExaminer.get(item.examinerId);
    if (cases) cases.push(item);
    else byExaminer.set(item.examinerId, [item]);
  }
  const examiners = [...byExaminer.values()].sort(([a], [b]) =>
    a.examinerName.localeCompare(b.examinerName, 'ko') || a.examinerId.localeCompare(b.examinerId));

  return <table
    className={usedMethods.length > 3 ? 'adm-report-details adm-report-details-wide' : 'adm-report-details'}
    style={{ '--adm-report-ai-count': usedMethods.length } as CSSProperties}
  >
    <caption className="sr-only">심사관별 평가</caption>
    <colgroup>
      <col className="adm-report-examiner-col" /><col className="adm-report-case-col" />
      <col span={methodColumns.length * 2 + 2} />
    </colgroup>
    <thead>
      <tr>
        <th scope="col" rowSpan={3}>심사관</th><th scope="col" rowSpan={3}>사례</th>
        <th scope="colgroup" colSpan={methodColumns.length * 2}>AI별 평가</th>
        <th scope="colgroup" colSpan={2} rowSpan={2}>출원 전체</th>
      </tr>
      <tr>{methodColumns.map(method => <th key={method?.id ?? 'empty'} colSpan={2} scope="colgroup">{method?.name ?? '공개 결과 없음'}</th>)}</tr>
      <tr>
        {methodColumns.map(method => <Fragment key={method?.id ?? 'empty'}><th scope="col">인용여부</th><th scope="col">평균점수</th></Fragment>)}
        <th scope="col">인용여부</th><th scope="col">평균점수</th>
      </tr>
    </thead>
    {examiners.map(cases => chunks(cases, casesPerGroup).map((group, groupIndex) =>
      <tbody key={group[0].id}>{group.map((item, rowIndex) => {
        const ranks = aiPrintRanks(item);
        return <tr key={item.id}>
          {rowIndex === 0 && <th className="adm-report-examiner" scope="rowgroup" rowSpan={group.length}>
            {item.examinerName}{item.division && <><br /><small>{item.division}</small></>}
          </th>}
          <th className="adm-report-case" scope="row">
            사례{groupIndex * casesPerGroup + rowIndex + 1}<br /><small>{item.applicationNumber}</small>
            {allMonths && <><br /><small>{item.monthId}</small></>}
          </th>
          {methodColumns.map(method => {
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
    {!examiners.length && <tbody><tr><td colSpan={4 + methodColumns.length * 2}>선택한 범위에 선정 확정된 출원이 없습니다.</td></tr></tbody>}
  </table>;
}
