import React, { useEffect, useRef, useState } from 'react'
import { NavLink, Routes, Route, Link, useParams, useNavigate } from 'react-router-dom'
import { Activity, Home, Radio, BarChart3, Sparkles, MessageCircle, Users, Settings, User, Menu, X } from 'lucide-react'

const M = '/api/matches/demo', TEAMS = ['Mumbai Mavericks', 'Bengaluru Blazers']
const NAV = [['Overview', '/', Home], ['Live Matches', '/matches', Radio], ['Scorecards', '/scorecards', BarChart3], ['AI Match Insights', '/insights', Sparkles], ['Ask the Match', '/ask', MessageCircle], ['Fan Zone', '/community', Users], ['Settings', '/settings', Settings], ['Profile', '/profile', User]]
const stored = key => { try { return JSON.parse(localStorage.getItem(key)) } catch { return null } }
const store = (key, v) => { try { v === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)) } catch {} }
const batting = b => TEAMS[(b.innings + 1) % 2]
const mark = b => b.wicket ? 'W' : b.extra ? `${b.runs}${b.extra}` : b.runs

function useLive() {
  const [balls, setBalls] = useState([]), [chat, setChat] = useState([]), [online, setOnline] = useState(false), [summary, setSummary] = useState('')
  const seq = useRef(0)
  useEffect(() => {
    let ws, timer, stopped = false
    const connect = () => {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?matchId=demo&since=${seq.current}`)
      ws.onopen = () => setOnline(true)
      ws.onclose = () => { setOnline(false); if (!stopped) timer = setTimeout(connect, 1000) }
      ws.onmessage = e => {
        const d = JSON.parse(e.data)
        if (d.type === 'ball') { if (d.seq > seq.current) { seq.current = d.seq; setBalls(l => [...l, d].slice(-300)) } }
        else if (d.type === 'commentary') setBalls(l => l.map(b => b.seq === d.seq ? { ...b, commentary: d.text } : b))
        else if (d.type === 'chat') setChat(l => [...l, d].slice(-50))
        else if (d.type === 'summary') setSummary(d.text)
      }
    }
    const start = async () => {
      try {
        const { matches } = await (await fetch('/api/matches')).json()
        const { messages } = await (await fetch(M + '/chat')).json()
        if (stopped) return
        seq.current = Math.max(0, (matches[0].score?.seq ?? 0) - 250); setChat(messages); connect()
      } catch { if (!stopped) timer = setTimeout(start, 2000) }
    }
    start()
    return () => { stopped = true; clearTimeout(timer); ws?.close() }
  }, [])
  return { balls, chat, online, summary }
}

function usePoll(path) {
  const [data, setData] = useState(null)
  useEffect(() => {
    const load = () => fetch(path).then(r => r.json()).then(setData).catch(() => {})
    load(); const t = setInterval(load, 3000); return () => clearInterval(t)
  }, [path])
  return data
}

const Page = ({ title, note, children }) => <><div className="page-heading"><div><h1>{title}</h1><p>{note}</p></div></div>{children}</>
const Panel = ({ title, children }) => <section className="panel"><div className="panel-title"><h3>{title}</h3></div>{children}</section>
const Table = ({ head, rows }) => rows.length ? <div className="table-scroll"><table><thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div> : <p>Nothing to show yet.</p>
const Stat = ({ label, value }) => <div className="stat-card"><span>{label}</span><b>{value}</b></div>

// Rough run-rate formula, not an AI model
function chase(b) {
  if (!b?.target) return null
  const left = 120 - (b.state?.legal ?? Math.floor(+b.overs) * 6 + Math.round((b.overs % 1) * 10))
  const need = b.target - b.score
  if (need <= 0) return { need: 0, left, rrr: 0, win: 100 }
  if (left <= 0 || b.wickets >= 10) return { need, left, rrr: 0, win: 0 }
  const rrr = need * 6 / left
  const win = Math.round(100 / (1 + Math.exp((rrr - 7.5) * 0.6 + (b.wickets - 5) * 0.35)))
  return { need, left, rrr: +rrr.toFixed(2), win }
}
const legalCount = o => { const [a, c] = o.split('.').map(Number); return a * 6 + c }

function Hero({ b }) {
  if (!b) return <section className="hero-match"><p>Waiting for the first ball…</p></section>
  const c = chase(b)
  return <section className="hero-match" aria-live="polite"><p>🏏 {TEAMS[0]} v {TEAMS[1]} · Innings {b.innings}</p><h2>{batting(b)} {b.score}/{b.wickets} <small>({b.overs} ov)</small></h2><p>{c ? `Target ${b.target}. Need ${c.need} from ${c.left} balls.` : 'Setting a target.'}</p><Link className="primary-btn" to="/match/demo">Match details</Link></section>
}
function Stats({ b }) {
  const c = chase(b)
  return <div className="stats-grid"><Stat label="RUN RATE" value={b?.runRate ?? '–'}/><Stat label="REQUIRED RATE" value={c?.rrr ?? '–'}/><Stat label="WIN ESTIMATE" value={c ? `${c.win}%` : '–'}/><Stat label="PROJECTED SCORE" value={b && legalCount(b.overs) ? Math.round(b.score + b.runRate * (120 - legalCount(b.overs)) / 6) : '–'}/></div>
}
const Commentary = ({ balls, newest }) => <Panel title="Commentary">{(newest ? [...balls].reverse() : balls).slice(0, 40).map(x => <p key={x.seq}><b>{x.over - 1}.{x.ball} · {mark(x)}</b> {x.commentary}</p>)}</Panel>

function Card({ balls }) {
  const bat = {}, bowl = {}, overs = {}, falls = [], stands = []
  let extras = 0, stand = 0, prevScore = 0
  for (const x of balls) {
    const a = bat[x.batter] ??= { r: 0, b: 0, f: 0, s: 0 }, w = bowl[x.bowler] ??= { b: 0, r: 0, w: 0 }
    const wideNb = x.extra === 'wd' || x.extra === 'nb', bye = x.extra === 'b' || x.extra === 'lb'
    if (x.extra !== 'wd') a.b++
    if (!x.extra) { a.r += x.runs; if (x.runs === 4) a.f++; if (x.runs === 6) a.s++ } else extras += x.runs
    if (!wideNb) w.b++
    if (!bye) w.r += x.runs
    stand += x.score - prevScore; prevScore = x.score
    if (x.wicket) { w.w++; falls.push([x.wickets, x.batter, x.score, x.overs]); stands.push([x.wickets, stand]); stand = 0 }
    overs[x.over] = (overs[x.over] ?? 0) + x.runs
  }
  if (stand) stands.push(['current', stand])
  return <><Panel title={`Batting · extras ${extras}`}><Table head={['Batter', 'R', 'B', '4s', '6s', 'SR']} rows={Object.entries(bat).map(([n, p]) => [n, p.r, p.b, p.f, p.s, p.b ? (p.r * 100 / p.b).toFixed(1) : '-'])}/></Panel>
    <Panel title="Bowling"><Table head={['Bowler', 'O', 'R', 'W']} rows={Object.entries(bowl).map(([n, p]) => [n, `${Math.floor(p.b / 6)}.${p.b % 6}`, p.r, p.w])}/></Panel>
    <div className="two-col"><Panel title="Fall of wickets"><Table head={['Wkt', 'Batter', 'Score', 'Over']} rows={falls}/></Panel><Panel title="Partnerships"><Table head={['Wicket', 'Runs']} rows={stands}/></Panel></div>
    <Panel title="Over by over"><Table head={['Over', 'Runs']} rows={Object.entries(overs)}/></Panel></>
}

export default function App() {
  const live = useLive(), nav = useNavigate()
  const [session, setSession] = useState(() => stored('kb')), [open, setOpen] = useState(false), [newest, setNewest] = useState(() => stored('kb-newest') ?? true), [error, setError] = useState(''), [answers, setAnswers] = useState([])
  const info = usePoll('/api/matches'), board = usePoll(M + '/leaderboard'), history = usePoll(M + '/results')
  const b = live.balls.at(-1), innings = b ? live.balls.filter(x => x.innings === b.innings) : [], next = info?.matches[0].nextOver
  const results = history?.results ?? []

  async function api(path, body) {
    try {
      const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session?.token}` }, body: JSON.stringify(body) })
      const data = await res.json().catch(() => { throw Error('Cannot reach the backend. Check that npm start is still running.') })
      if (res.status === 401 && session) logout()
      if (!res.ok) throw Error(data.error)
      setError(''); return data
    } catch (e) { setError(e instanceof TypeError ? 'Cannot reach the backend. Check that npm start is still running.' : e.message); return null }
  }
  function logout() { store('kb', null); setSession(null) }
  async function auth(e, mode) {
    e.preventDefault()
    const form = Object.fromEntries(new FormData(e.target))
    if (mode === 'signup' && form.password !== form.confirm) return setError('Passwords do not match')
    const data = await api('/api/auth/' + mode, form)
    if (data) { store('kb', data); setSession(data); nav('/') }
  }
  async function submit(e, path, key, done) {
    e.preventDefault(); const form = e.target, value = form[0].value
    if (!session) return setError('Please log in first.')
    setError('Sending…')
    const data = await api(M + path, { [key]: value })
    if (data) { form.reset(); done?.(data, value) }
  }
  const authPage = mode => <Page title={mode === 'login' ? 'Log in' : 'Create account'}><form className="panel" onSubmit={e => auth(e, mode)}>{mode === 'signup' && <input name="name" aria-label="Name" placeholder="Name" required/>}<input name="email" type="email" aria-label="Email" placeholder="Email" required/><input name="password" type="password" aria-label="Password" placeholder="Password" minLength={6} required/>{mode === 'signup' && <input name="confirm" type="password" aria-label="Confirm password" placeholder="Confirm password" required/>}<button className="primary-btn">{mode === 'login' ? 'Log in' : 'Sign up'}</button><p><Link to={mode === 'login' ? '/register' : '/login'}>{mode === 'login' ? 'Need an account? Register' : 'Have an account? Log in'}</Link></p></form></Page>
  const resultsPanel = <Panel title="Completed innings"><Table head={['Innings', 'Team', 'Score', 'Overs']} rows={results.map(r => [r.innings, batting(r), `${r.score}/${r.wickets}`, r.overs])}/></Panel>
  const sidebar = <aside className="sidebar"><Link to="/" className="brand"><span className="brand-mark"><Activity size={19}/></span><span>krikbuzz <i>live</i></span></Link>{NAV.map(([name, path, Icon]) => <NavLink key={path} to={path} end aria-label={name} onClick={() => setOpen(false)} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}><Icon size={17}/><span>{name}</span></NavLink>)}</aside>

  function Matches() {
    const [q, setQ] = useState(''), [tab, setTab] = useState('Live')
    return <Page title="Matches"><input aria-label="Search matches" placeholder="Search team" value={q} onChange={e => setQ(e.target.value)}/><select aria-label="Filter" value={tab} onChange={e => setTab(e.target.value)}><option>Live</option><option>Upcoming</option><option>Completed</option></select>{tab === 'Live' && TEAMS.join(' ').toLowerCase().includes(q.toLowerCase()) ? <Hero b={b}/> : tab === 'Completed' ? resultsPanel : <p>No matches found. This demo has one continuous match.</p>}</Page>
  }
  function Detail() {
    return useParams().id === 'demo' ? <Page title="Match details" note="Demo venue"><Hero b={b}/><Stats b={b}/><Commentary balls={innings} newest={newest}/></Page> : <Page title="Match not found"/>
  }

  return <div className="app-shell">
    {sidebar}
    <div className={open ? 'mobile-sidebar open' : 'mobile-sidebar'}>{sidebar}<button className="close-mobile" aria-label="Close menu" onClick={() => setOpen(false)}><X/></button></div>
    <main className="main-area"><header className="topbar"><button className="mobile-menu" aria-label="Menu" onClick={() => setOpen(true)}><Menu size={19}/></button><span role="status">{live.online ? '● Live' : 'Connecting…'}</span>{session ? <button className="outline-btn" onClick={logout}>Log out</button> : <Link className="outline-btn" to="/login">Log in</Link>}</header>
    <div className="page-content">{error && <p role="alert" className="toast">{error} <button className="outline-btn" onClick={() => setError('')}>Close</button></p>}
      <Routes>
        <Route path="/" element={<Page title={`Welcome${session ? ', ' + session.user.name : ''}`} note="Live from the demo match"><Hero b={b}/><Stats b={b}/><div className="two-col">{resultsPanel}<Panel title="Upcoming and news"><p>No fixtures or news source is connected.</p></Panel></div></Page>}/>
        <Route path="/matches" element={Matches()}/>
        <Route path="/match/:id" element={<Detail/>}/>
        <Route path="/scorecards" element={<Page title="Scorecard" note={b && `${batting(b)} · ${b.score}/${b.wickets}`}><Card balls={innings}/></Page>}/>
        <Route path="/insights" element={<Page title="Match insights" note="Estimates use simple run-rate formulas, not an AI model"><Stats b={b}/><Panel title="Momentum: last 12 deliveries"><p>{innings.slice(-12).map(mark).join('  ') || '–'}</p></Panel><Panel title="Latest innings summary"><p>{live.summary || 'Appears when an innings ends while this page is open.'}</p></Panel></Page>}/>
        <Route path="/ask" element={<Page title="Ask the Match" note="Answers about the current innings"><div className="panel">{!session && <p className="message"><b>Log in to use this.</b> <Link className="primary-btn" to="/login">Log in</Link> <Link className="outline-btn" to="/register">Sign up</Link></p>}{['What is the score?', 'Who is the top scorer?', 'Who is bowling?', 'What is the run rate?'].map(q => <button className="outline-btn" key={q} disabled={!session} onClick={async () => { const d = await api(M + '/ask', { question: q }); if (d) setAnswers(l => [...l, { q, a: d.answer }]) }}>{q}</button>)}{answers.map((a, i) => <div className="message" key={i}><b>{a.q}</b><p>{a.a}</p></div>)}<form className="chat-composer" onSubmit={e => submit(e, '/ask', 'question', (d, q) => setAnswers(l => [...l, { q, a: d.answer }]))}><input aria-label="Question" placeholder="Who is the top scorer?" required/><button className="send-btn">Ask</button></form></div></Page>}/>
        <Route path="/community" element={<Page title="Fan Zone"><Panel title={`Predict ${next ? `innings ${next.innings}, over ${next.over}` : ''}`}>{['0-5', '6-10', '11+'].map(bucket => <button className="outline-btn" key={bucket} disabled={!next} onClick={async () => { if (await api(M + '/predictions', { ...next, bucket })) setError(`Saved: ${bucket}`) }}>{bucket}</button>)}</Panel><Panel title="Leaderboard"><Table head={['Fan', 'Points']} rows={(board?.leaderboard ?? []).map(u => [u.name, u.points])}/></Panel><Panel title="Chat">{!session && <p className="message"><b>Log in to use this.</b> <Link className="primary-btn" to="/login">Log in</Link> <Link className="outline-btn" to="/register">Sign up</Link></p>}{live.chat.map(m => <div className="message" key={m.id}><b>{m.name}</b> <small>{new Date(m.at).toLocaleTimeString()}</small><p>{m.text}</p></div>)}<form className="chat-composer" onSubmit={e => submit(e, '/chat', 'text')}><input aria-label="Message" placeholder="Join the conversation" maxLength={200} required/><button className="send-btn">Send</button></form></Panel></Page>}/>
        <Route path="/settings" element={<Page title="Settings"><Panel title="Commentary"><label><input type="checkbox" checked={newest} onChange={e => { setNewest(e.target.checked); store('kb-newest', e.target.checked) }}/> Newest ball first</label></Panel>{session?.user.role === 'admin' && <Panel title="Simulator (admin)"><button className="primary-btn" onClick={() => api('/api/admin/simulator', { running: true })}>Start</button><button className="outline-btn" onClick={() => api('/api/admin/simulator', { running: false })}>Stop</button></Panel>}</Page>}/>
        <Route path="/profile" element={<Page title="Profile">{session ? <Panel title={session.user.name}><p>{session.user.email} · {session.user.role}</p></Panel> : <p><Link to="/login">Log in to see your profile.</Link></p>}</Page>}/>
        <Route path="/login" element={authPage('login')}/>
        <Route path="/register" element={authPage('signup')}/>
        <Route path="*" element={<Page title="Page not found"/>}/>
      </Routes>
    </div></main>
  </div>
}
