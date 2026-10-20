import type {LocalDate} from '@/modules/ledger/types';
export type Quote={instrumentId:string;price:string;currency:'KRW'|'USD';change:string|null;changePct:string|null;changePeriod:'previous_close'|'24h'|null;provider:string;asOf:string|null;fetchedAt:string;delayed:boolean|null};
export type Fx={base:'USD';quote:'KRW';rate:string;referenceDate:LocalDate;provider:string;fetchedAt:string};
