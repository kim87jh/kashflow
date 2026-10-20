'use client';
import {useEffect,type ReactNode} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {LayoutDashboard,ArrowLeftRight,CalendarDays,Landmark,ChartNoAxesCombined,Plus,LogOut,ArrowUpRight} from 'lucide-react';
import {browserClient} from '@/lib/supabase/browser';
const links=[{href:'/',label:'대시보드',icon:LayoutDashboard},{href:'/transactions',label:'지출 · 예산',icon:ArrowLeftRight},{href:'/subscriptions',label:'구독 · 일정',icon:CalendarDays},{href:'/debts',label:'부채 관리',icon:Landmark},{href:'/investments',label:'투자 자산',icon:ChartNoAxesCombined}];
export function AppShell({children,userId}:{children:ReactNode;userId:string}){
  const path=usePathname();
  async function logout(){await browserClient().auth.signOut();new BroadcastChannel('kashflow-auth').postMessage('logout');window.location.replace('/login');}
  useEffect(()=>{const channel=new BroadcastChannel('kashflow-auth');channel.onmessage=()=>window.location.replace('/login');return()=>channel.close();},[]);
  return <div className="app-shell"><aside className="sidebar"><nav aria-label="주 메뉴"><Link href="/" className="brand"><span className="brand-mark">k<ArrowUpRight size={15}/></span>Kashflow<span className="brand-dot">.</span></Link><div className="nav-caption">MY WORKSPACE</div><div className="nav-list">{links.map(({href,label,icon:Icon})=><Link className={path===href?'nav-item active':'nav-item'} key={href} href={href}><Icon size={19}/><span>{label}</span>{path===href&&<span className="active-dot"/>}</Link>)}</div></nav><div className="sidebar-bottom"><div className="personal-card"><span className="avatar">나</span><div><strong>나의 워크스페이스</strong><small>PERSONAL ACCOUNT</small></div></div><button className="logout" onClick={logout}><LogOut size={16}/>로그아웃</button></div></aside><div className="main-shell"><header className="topbar"><div className="topbar-greeting">작은 기록, 더 큰 여유 <span>✦</span></div><div className="topbar-actions"><span className="private-tag"><span/>개인 워크스페이스</span><Link className="button primary compact" href="/transactions?add=1"><Plus size={17}/>지출 추가</Link></div></header><main className="main-content" key={userId}>{children}</main><footer className="app-footer"><span>kashflow — make room for tomorrow.</span><span>나의 돈, 나의 페이스.</span></footer></div></div>;
}
