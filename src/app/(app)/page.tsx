'use client';
import Link from 'next/link';
import {LedgerStats} from '@/modules/ledger/ui/ledger-page';
import {useWorkspace} from '@/modules/ledger/ui/use-ledger';
export default function Home(){const {data,error}=useWorkspace();return <div className="page"><div className="eyebrow">OVERVIEW</div><h1>나의 현금흐름</h1><p className="muted">오늘의 기록이, 내일의 여유로 이어지도록.</p>{error&&<p role="alert">{error}</p>}<LedgerStats month={data?.today.slice(0,7)??''}/>{!data?.accounts.length&&<section className="card empty"><h2>나의 첫 계좌를 추가해 보세요</h2><p>계좌를 등록하면 현금흐름을 정리할 수 있어요.</p><Link href="/transactions" className="button primary">계좌 등록하기</Link></section>}</div>;}
