import type {OccurrenceRef,LocalDate,TransactionKind,Money} from '@/modules/ledger/types';
export type ForecastItem={ref:OccurrenceRef;dueOn:LocalDate;kind:TransactionKind|'subscription';amount:Money;direction:'in'|'out'|'neutral';categoryId:string|null;state:'pending'|'paid'|'skipped'};
