import { useState, useCallback, useEffect } from "react";

// Codes and calls as printed on the WFTDA StatsBook Penalties sheet (and CRG's wftda2018 list).
// N = Interference, I = Illegal Procedure — these were swapped before.
const PENALTY_CODES = [
    { code: "?", label: "Unknown" },
    { code: "A", label: "High Block" },
    { code: "B", label: "Back Block" },
    { code: "C", label: "Illegal Contact", also: "Early/Late Hit · OOP Block" },
    { code: "D", label: "Direction", also: "Stop Block" },
    { code: "E", label: "Leg Block" },
    { code: "F", label: "Forearm" },
    { code: "G", label: "Misconduct", also: "Insubordination" },
    { code: "H", label: "Head Block" },
    { code: "I", label: "Illegal Procedure", also: "Star Pass Violation" },
    { code: "L", label: "Low Block" },
    { code: "M", label: "Multiplayer" },
    { code: "N", label: "Interference", also: "Delay of Game" },
    { code: "P", label: "Illegal Position", also: "Destruction · OOB · Failure to…" },
    { code: "X", label: "Cut", also: "Illegal Re-entry" },
];

const alphanumSort = (a, b) => a.toString().localeCompare(b.toString());
// "7" and "007" are different skater numbers, so de-duplicate on the exact string
const parseRoster = raw => [...new Set(raw.split(/[\n,]+/).map(s=>s.trim()).filter(Boolean))].sort(alphanumSort);
const SCREEN = { SETUP: "setup", GAME: "game", REVIEW: "review" };

// ── Persistence: the game survives a Safari reload / the web app being killed ──
const KEY = name => `penalty-wrangler:${name}`;
const LIVE_KEYS = ["teams","period","jam","jams","halftime","exported"].map(KEY);   // per-game: cleared on Start Game and End Game
const ALL_KEYS  = [...LIVE_KEYS, ...["screen","gameData","finalJams","finalTeams"].map(KEY)];
const clearKeys = keys => keys.forEach(k => { try { localStorage.removeItem(k); } catch { /* storage unavailable */ } });

// useState that is mirrored to localStorage; falls back to `initial` when nothing (or garbage) is stored
const usePersisted = (key, initial) => {
    const [value, setValue] = useState(() => {
        try { const raw = localStorage.getItem(key); return raw!=null ? JSON.parse(raw) : initial; }
        catch { return initial; }
    });
    useEffect(() => {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or unavailable */ }
    }, [key, value]);
    return [value, setValue];
};

const emptyJam = () => ({
    lead: { teamA: false, teamB: false },
    lost: { teamA: false, teamB: false },
    jamEnd: null,
    starPass: { teamA: false, teamB: false },
    penalties: [],
});

const blendHex = (hex, targetHex, amount) => {
    const parse = h => [parseInt(h.slice(1,3),16), parseInt(h.slice(3,5),16), parseInt(h.slice(5,7),16)];
    const [r1,g1,b1] = parse(hex), [r2,g2,b2] = parse(targetHex);
    return `#${[Math.round(r1+(r2-r1)*amount),Math.round(g1+(g2-g1)*amount),Math.round(b1+(b2-b1)*amount)].map(v=>v.toString(16).padStart(2,"0")).join("")}`;
};
const lostColor = tc => blendHex(tc, "#374151", 0.55);

const C = {
    bg:"#f0f2f5", surface:"#ffffff", surfaceHigh:"#e8eaed", surfaceMid:"#f5f6f8",
    border:"#d1d5db", accent:"#b45309",   // white on accent 5.0:1
    textPrimary:"#111827", textSecondary:"#6b7280",
    danger:"#dc2626",
};

// Penalty count colours, matched to CRG Scoreboard's LineupTracking: 5 yellow, 6 orange,
// 7 red (foul out). 4 keeps the neutral fill with a yellow outline ("one away from yellow").
// Dark text on yellow/orange (13.6:1, 7.7:1); white on red (4.9:1; LineupTracking's black
// on red is only 3.6:1).
const LT_YELLOW = "#e8e84c";
const PENALTY_LEVELS = {
    4: { fill:null,      fg:"#111827", outline:LT_YELLOW },
    5: { fill:LT_YELLOW, fg:"#111827" },
    6: { fill:"#f0963a", fg:"#111827" },
    7: { fill:"#d53022", fg:"#ffffff" },
};
const penaltyLevel = count => count>=4 ? PENALTY_LEVELS[Math.min(count,7)] : null;
// background / 3px outline for any surface that shows a level
const levelFill = (lvl, neutral) => lvl?.fill || neutral;
const levelEdge = (lvl, px=3) => lvl?.outline ? `inset 0 0 0 ${px}px ${lvl.outline}` : undefined;

const btn = (extra={}) => ({
    border:"none", cursor:"pointer", fontFamily:"inherit", fontWeight:700,
    letterSpacing:"0.04em", borderRadius:8, transition:"all 0.12s ease", ...extra,
});


const isLeadDisabled = (myKey, lead, lost) => {
    const otherKey = myKey==="teamA"?"teamB":"teamA";
    return (lost[myKey] && !lead[myKey]) || lead[otherKey];
};

const jamHasData = jd => jd.penalties.length>0 || !!jd.jamEnd ||
    ["teamA","teamB"].some(tk => jd.lead?.[tk] || jd.lost?.[tk] || jd.starPass?.[tk]);

const computeAutoJamEnd = (jamData) => {
    if (jamData.jamEnd === "injury") return "injury";
    const canCallOff = ["teamA","teamB"].some(tk => jamData.lead[tk] && !jamData.lost[tk]);
    if (canCallOff) return "lead";
    return "2min";
};

// ════════════════════════════════════════════════════════════════════════════
// SETUP
// ════════════════════════════════════════════════════════════════════════════
function SetupScreen({ onStart }) {
    const [teamAName, setTeamAName] = useState("");
    const [teamBName, setTeamBName] = useState("");
    const [teamAColor, setTeamAColor] = useState("#3b82f6");
    const [teamBColor, setTeamBColor] = useState("#dc2626");
    const [teamARosterRaw, setTeamARosterRaw] = useState("");
    const [teamBRosterRaw, setTeamBRosterRaw] = useState("");

    const rosterA = parseRoster(teamARosterRaw);
    const rosterB = parseRoster(teamBRosterRaw);
    const canStart = teamAName.trim() && teamBName.trim() && rosterA.length>0 && rosterB.length>0;

    const inp = { background:C.surfaceHigh, border:`1px solid ${C.border}`, borderRadius:8, color:C.textPrimary, fontFamily:"inherit", fontSize:15, padding:"10px 12px", width:"100%", boxSizing:"border-box", outline:"none" };

    return (
        <div style={{ minHeight:"100vh", background:C.bg, display:"flex", flexDirection:"column", alignItems:"center", paddingBottom:40 }}>
            <div style={{ width:"100%", background:C.surface, borderBottom:`1px solid ${C.border}`, padding:"calc(16px + env(safe-area-inset-top)) 32px 16px", marginBottom:32 }}>
                <div style={{ fontSize:11, color:C.accent, fontWeight:800, letterSpacing:"0.2em", textTransform:"uppercase", marginBottom:2 }}>WFTDA</div>
                <div style={{ fontSize:24, fontWeight:900, color:C.textPrimary }}>Penalty Wrangler <span style={{ color:C.textSecondary, fontWeight:400, fontSize:14 }}>· Game Setup</span></div>
            </div>
            <div style={{ width:"100%", maxWidth:920, padding:"0 32px", display:"grid", gridTemplateColumns:"1fr 1fr", gap:24 }}>
                {[
                    { label:"Team A", name:teamAName, setName:setTeamAName, color:teamAColor, setColor:setTeamAColor, raw:teamARosterRaw, setRaw:setTeamARosterRaw, roster:rosterA },
                    { label:"Team B", name:teamBName, setName:setTeamBName, color:teamBColor, setColor:setTeamBColor, raw:teamBRosterRaw, setRaw:setTeamBRosterRaw, roster:rosterB },
                ].map(({ label,name,setName,color,setColor,raw,setRaw,roster }) => (
                    <div key={label} style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:12, padding:20, borderTop:`3px solid ${color}` }}>
                        <div style={{ fontSize:12, color, fontWeight:800, textTransform:"uppercase", letterSpacing:"0.1em", marginBottom:12 }}>{label}</div>
                        <div style={{ display:"flex", gap:8, marginBottom:10 }}>
                            <input style={{ ...inp, flex:1 }} placeholder="Team name" value={name} onChange={e=>setName(e.target.value)} />
                            <div style={{ display:"flex", alignItems:"center", gap:6, background:C.surfaceHigh, border:`1px solid ${C.border}`, borderRadius:8, padding:"0 12px" }}>
                                <span style={{ color:C.textSecondary, fontSize:12 }}>Color</span>
                                <input type="color" value={color} onChange={e=>setColor(e.target.value)} style={{ width:32, height:32, border:"none", background:"none", cursor:"pointer", padding:0 }} />
                            </div>
                        </div>
                        <textarea style={{ ...inp, height:120, resize:"vertical", fontSize:14 }} placeholder={"Roster numbers, one per line or comma-separated\ne.g. 42, 007, 1312, 69"} value={raw} onChange={e=>setRaw(e.target.value)} />
                        {roster.length>0 && <div style={{ color:C.textSecondary, fontSize:12, marginTop:6 }}>{roster.length} skaters: {roster.slice(0,8).join(", ")}{roster.length>8?" …":""}</div>}
                    </div>
                ))}
            </div>
            <div style={{ width:"100%", maxWidth:920, padding:"20px 32px 0" }}>
                <button style={{ ...btn(), width:"100%", padding:"16px 0", fontSize:16, background:canStart?C.accent:C.surfaceHigh, color:canStart?"#fff":C.textSecondary }}
                        disabled={!canStart}
                        onClick={()=>onStart({ teamA:{name:teamAName.trim(),color:teamAColor,roster:rosterA}, teamB:{name:teamBName.trim(),color:teamBColor,roster:rosterB} })}>
                    START GAME →
                </button>
            </div>
        </div>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// CODE GRID + CODE SHEET — the one way to pick or change a penalty code
// ════════════════════════════════════════════════════════════════════════════
function CodeGrid({ currentCode, onSelect }) {
    return (
        <div style={{ display:"grid", gridTemplateColumns:"repeat(5, 1fr)", gap:8 }}>
            {PENALTY_CODES.map(({ code, label, also }) => {
                const active = currentCode===code;
                return (
                    <button key={code}
                            style={{ ...btn(), background:active?C.accent:C.surfaceHigh, color:active?"#fff":C.textPrimary, border:`1px solid ${active?C.accent:C.border}`, padding:"12px 4px", minHeight:64, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:4 }}
                            onClick={()=>onSelect(code)}>
                        <span style={{ fontSize:24, fontWeight:900, lineHeight:1 }}>{code}</span>
                        <span style={{ fontSize:11, color:active?"rgba(255,255,255,0.8)":C.textSecondary, lineHeight:1.2, textAlign:"center" }}>{label}</span>
                        {also && <span style={{ fontSize:10, color:active?"rgba(255,255,255,0.7)":C.textSecondary, opacity:0.85, lineHeight:1.2, textAlign:"center" }}>{also}</span>}
                    </button>
                );
            })}
        </div>
    );
}

// Opened from a roster tile (new penalty) or from an existing penalty (edit: currentCode set)
function CodeSheet({ team, skater, count, currentCode, onSelect, onRemove, onCancel }) {
    const isEdit = currentCode!=null;
    const sub = isEdit ? "Change code" : count===0 ? "First penalty" : `${count} so far`;
    return (
        <div onClick={onCancel} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", display:"flex", alignItems:"flex-end", zIndex:100 }}>
            <div onClick={e=>e.stopPropagation()} style={{ width:"100%", background:C.surface, borderRadius:"20px 20px 0 0", borderTop:`4px solid ${team.color}`, padding:"16px 20px calc(24px + env(safe-area-inset-bottom))", boxSizing:"border-box" }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16 }}>
                    <div style={{ display:"flex", alignItems:"baseline", gap:12 }}>
                        <span style={{ fontSize:32, fontWeight:900, color:team.color, lineHeight:1 }}>#{skater}</span>
                        <span style={{ fontSize:14, fontWeight:700, color:C.textPrimary }}>{team.name}</span>
                        <span style={{ fontSize:14, color:C.textSecondary }}>· {sub}</span>
                    </div>
                    <div style={{ display:"flex", gap:8 }}>
                        {isEdit && onRemove && (
                            <button onClick={onRemove} style={{ ...btn(), background:"none", color:C.danger, border:`1px solid ${C.danger}`, padding:"12px 20px", fontSize:15 }}>Remove</button>
                        )}
                        <button onClick={onCancel} style={{ ...btn(), background:C.surfaceHigh, color:C.textSecondary, padding:"12px 20px", fontSize:15 }}>Cancel</button>
                    </div>
                </div>
                <CodeGrid currentCode={currentCode} onSelect={onSelect} />
            </div>
        </div>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// SKATER GRID — roster tiles with penalty count + 4/5/6/7 warning; used on the
// wrangle screen and in the Jams-tab add sheet
// ════════════════════════════════════════════════════════════════════════════
function SkaterGrid({ roster, counts, fouledOut, marked, color, onTap }) {
    return (
        <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(84px, 1fr))", gap:8 }}>
            {roster.map(num => {
                const count = counts[num]||0;
                const fo = !!fouledOut[num];
                const lvl = penaltyLevel(count);
                return (
                    <button key={num} disabled={fo} onClick={()=>onTap(num)}
                            style={{ ...btn(), position:"relative", minHeight:68, padding:"10px 4px", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:4,
                                background:levelFill(lvl, C.surfaceHigh), border:`2px solid ${lvl?.fill || lvl?.outline || C.border}`,
                                boxShadow:levelEdge(lvl, 2), color:lvl?lvl.fg:C.textPrimary, cursor:fo?"not-allowed":"pointer" }}>
                        <span style={{ fontSize:22, fontWeight:900, lineHeight:1 }}>{num}</span>
                        <span style={{ fontSize:12, fontWeight:800, lineHeight:1, minHeight:12, color:lvl?.fill?lvl.fg:C.textSecondary }}>
                            {fo?"FOUL OUT":count>0?`${count} pen`:""}
                        </span>
                        {/* white ring keeps the dot visible on a solid red tile */}
                        {marked.has(num) && <span style={{ position:"absolute", top:6, right:6, width:9, height:9, borderRadius:5, background:color, boxShadow:"0 0 0 2px #fff" }} />}
                    </button>
                );
            })}
        </div>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// JAM REPORT — compact, non-blocking card above the This-Jam strips
// ════════════════════════════════════════════════════════════════════════════
const REPORT_SECONDS = 20;

function JamReport({ period, jam, jamData, teams, onDismiss }) {
    const [remaining, setRemaining] = useState(REPORT_SECONDS);
    useEffect(() => {
        const iv = setInterval(()=>setRemaining(r=>Math.max(0, r-1)), 1000);
        return ()=>clearInterval(iv);
    }, []);
    // dismiss from an effect, not inside the state updater (that updates the parent mid-render)
    useEffect(() => { if (remaining===0) onDismiss(); }, [remaining, onDismiss]);

    const endLabel = jamData.jamEnd==="2min"?"2 Min":jamData.jamEnd==="injury"?"Injury":null; // "Called off" sits on the lead badge
    const pill = (label, col) => (
        <span key={label} style={{ fontSize:12, fontWeight:800, color:col, background:`${col}18`, border:`1px solid ${col}`, borderRadius:6, padding:"3px 8px" }}>{label}</span>
    );

    return (
        // bottom offset leaves the This-Jam strips visible; pointerEvents:none keeps the board tappable around the card
        <div style={{ position:"absolute", left:0, right:0, bottom:68, display:"flex", justifyContent:"center", padding:"0 12px", pointerEvents:"none", zIndex:50 }}>
            <div style={{ pointerEvents:"auto", width:"100%", maxWidth:760, background:C.surface, borderRadius:14, border:`1px solid ${C.border}`, boxShadow:"0 8px 30px rgba(0,0,0,0.18)", overflow:"hidden" }}>
                <div style={{ height:3, background:C.surfaceHigh }}>
                    <div style={{ height:"100%", background:C.accent, transformOrigin:"left", transform:`scaleX(${remaining/REPORT_SECONDS})`, transition:"transform 1s linear" }} />
                </div>
                <div style={{ padding:"10px 14px 12px", display:"flex", flexDirection:"column", gap:10 }}>
                    <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                        <span style={{ fontSize:20, fontWeight:900, color:C.textPrimary }}>P{period} · J{jam}</span>
                        {endLabel && pill(endLabel, C.textSecondary)}
                        <div style={{ flex:1 }} />
                        <button onClick={onDismiss} style={{ ...btn(), minHeight:44, padding:"0 16px", fontSize:13, background:C.surfaceHigh, color:C.textSecondary }}>Dismiss · {remaining}s</button>
                    </div>
                    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
                        {["teamA","teamB"].map(tk => {
                            const tc = teams[tk].color;
                            const pens = jamData.penalties.filter(p=>p.team===tk);
                            const calledOff = jamData.lead?.[tk] && jamData.jamEnd==="lead";
                            const badges = [
                                jamData.lead?.[tk] && pill(calledOff?"Called off":"Lead", tc),
                                jamData.lost?.[tk] && pill("Lost", lostColor(tc)),
                                jamData.starPass?.[tk] && pill("★ SP", tc),
                            ].filter(Boolean);
                            return (
                                <div key={tk} style={{ display:"flex", flexDirection:"column", gap:6 }}>
                                    <div style={{ display:"flex", alignItems:"center", gap:6, flexWrap:"wrap", minHeight:24 }}>
                                        <span style={{ fontSize:13, fontWeight:900, color:tc }}>{teams[tk].name}</span>
                                        {badges}
                                    </div>
                                    <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                                        {pens.length===0
                                            ? <span style={{ fontSize:13, color:C.textSecondary }}>—</span>
                                            : pens.map((p,i)=>(
                                                <span key={i} style={{ display:"flex", alignItems:"center", gap:6, padding:"6px 10px", background:C.surfaceHigh, border:`1px solid ${C.border}`, borderLeft:`4px solid ${tc}`, borderRadius:8 }}>
                                                    <span style={{ fontSize:15, fontWeight:900, color:tc }}>#{p.skater}</span>
                                                    <span style={{ fontSize:15, fontWeight:900, color:C.textPrimary }}>{p.code}</span>
                                                </span>
                                            ))}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// ADD PENALTY SHEET (Jams tab) — same layout as the wrangle screen: both teams'
// tiles side by side → tap a skater → CodeSheet
// ════════════════════════════════════════════════════════════════════════════
function AddPenaltySheet({ period, jam, jamPenalties, teams, penaltyCount, fouledOut, onAdd, onCancel }) {
    const [pick, setPick] = useState(null); // { teamKey, skater }

    if (pick) return (
        <CodeSheet team={teams[pick.teamKey]} skater={pick.skater} count={penaltyCount[pick.teamKey]?.[pick.skater]||0} currentCode={null}
                   onSelect={code=>onAdd(pick.skater, pick.teamKey, code)} onCancel={()=>setPick(null)} />
    );

    return (
        <div onClick={onCancel} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", display:"flex", alignItems:"flex-end", zIndex:100 }}>
            <div onClick={e=>e.stopPropagation()} style={{ width:"100%", maxHeight:"85%", background:C.surface, borderRadius:"20px 20px 0 0", display:"flex", flexDirection:"column", gap:14, padding:"16px 20px calc(20px + env(safe-area-inset-bottom))", boxSizing:"border-box" }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                    <span style={{ fontSize:20, fontWeight:900, color:C.textPrimary }}>Add penalty · P{period} J{jam}</span>
                    <button onClick={onCancel} style={{ ...btn(), background:C.surfaceHigh, color:C.textSecondary, padding:"12px 20px", fontSize:15 }}>Cancel</button>
                </div>
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:16, overflowY:"auto" }}>
                    {["teamA","teamB"].map(tk => (
                        <div key={tk}>
                            <div style={{ fontSize:13, fontWeight:900, color:teams[tk].color, borderTop:`3px solid ${teams[tk].color}`, paddingTop:8, marginBottom:8 }}>{teams[tk].name}</div>
                            <SkaterGrid roster={teams[tk].roster} counts={penaltyCount[tk]||{}} fouledOut={fouledOut[tk]||{}}
                                        marked={new Set(jamPenalties.filter(p=>p.team===tk).map(p=>p.skater))} color={teams[tk].color}
                                        onTap={skater=>setPick({ teamKey:tk, skater })} />
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// JAM HISTORY
// ════════════════════════════════════════════════════════════════════════════
function JamHistory({ jams, teams, penaltyCount, fouledOut, onEditPenalty, onRemovePenalty, onEditJamMeta, onAddPenalty }) {
    const [expanded, setExpanded] = useState(null);
    const [editing, setEditing] = useState(null);   // { period, jam, index } → CodeSheet in edit mode
    const [adding, setAdding] = useState(null);     // { period, jam } → AddPenaltySheet

    const teamColor = k => k==="teamA"?teams.teamA.color:teams.teamB.color;
    const teamName  = k => k==="teamA"?teams.teamA.name:teams.teamB.name;

    const allJams = [];
    Object.entries(jams).forEach(([p,pj]) =>
        Object.entries(pj).sort(([a],[b])=>parseInt(a)-parseInt(b)).forEach(([j,jd]) => {
            if (jamHasData(jd)) allJams.push({ period:parseInt(p), jam:parseInt(j), data:jd });
        })
    );
    allJams.reverse();

    return (
        <>
            <div style={{ flex:1, overflowY:"auto", padding:"12px 10px" }}>
                {allJams.length===0 && <div style={{ textAlign:"center", color:C.textSecondary, fontSize:13, paddingTop:32 }}>No jams recorded yet</div>}
                {allJams.map(({ period, jam, data }) => {
                    const key = `${period}-${jam}`;
                    const isOpen = expanded===key;
                    const leadTeam = ["teamA","teamB"].find(tk=>data.lead?.[tk]);
                    const lostTeams = ["teamA","teamB"].filter(tk=>data.lost?.[tk]);
                    const jamEndLabel = data.jamEnd==="lead"?"Called Off":data.jamEnd==="2min"?"2 Min":data.jamEnd==="injury"?"Injury":null;

                    return (
                        <div key={key} style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:10, marginBottom:6, overflow:"hidden" }}>
                            {/* One-liner */}
                            <div style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 14px", cursor:"pointer" }} onClick={()=>setExpanded(isOpen?null:key)}>
                                <div style={{ minWidth:60 }}>
                                    <span style={{ fontSize:12, fontWeight:800, color:C.textSecondary }}>P{period}·</span>
                                    <span style={{ fontSize:14, fontWeight:900, color:C.accent }}>J{jam}</span>
                                </div>
                                <div style={{ display:"flex", gap:5, flex:1, flexWrap:"wrap" }}>
                                    {leadTeam && (
                                        <span style={{ fontSize:11, fontWeight:700, color:teamColor(leadTeam), background:`${teamColor(leadTeam)}18`, border:`1px solid ${teamColor(leadTeam)}`, borderRadius:4, padding:"2px 7px" }}>
                      {data.jamEnd==="lead"?"✓ Called Off":"Lead"}: {teamName(leadTeam)}
                    </span>
                                    )}
                                    {lostTeams.map(tk=>(
                                        <span key={tk} style={{ fontSize:11, fontWeight:700, color:lostColor(teamColor(tk)), background:`${lostColor(teamColor(tk))}18`, border:`1px solid ${lostColor(teamColor(tk))}`, borderRadius:4, padding:"2px 7px" }}>
                      Lost: {teamName(tk)}
                    </span>
                                    ))}
                                    {jamEndLabel && jamEndLabel!=="Called Off" && (
                                        <span style={{ fontSize:11, color:C.textSecondary, border:`1px solid ${C.border}`, borderRadius:4, padding:"2px 7px" }}>{jamEndLabel}</span>
                                    )}
                                    {data.penalties.length>0 && (
                                        <span style={{ fontSize:11, color:C.textSecondary, border:`1px solid ${C.border}`, borderRadius:4, padding:"2px 7px" }}>{data.penalties.length}p</span>
                                    )}
                                </div>
                                <span style={{ color:C.textSecondary, fontSize:14 }}>{isOpen?"▲":"▼"}</span>
                            </div>

                            {/* Expanded */}
                            {isOpen && (
                                <div style={{ borderTop:`1px solid ${C.border}`, padding:"12px 14px", background:C.surfaceMid, display:"flex", flexDirection:"column", gap:10 }}>
                                    {/* Meta editor */}
                                    <div style={{ display:"grid", gridTemplateColumns:"1fr auto 1fr", gap:8, alignItems:"start" }}>
                                        <div style={{ display:"flex", flexDirection:"column", gap:5 }}>
                                            <div style={{ fontSize:10, color:teamColor("teamA"), fontWeight:800, textTransform:"uppercase", letterSpacing:"0.1em", marginBottom:2, textAlign:"left" }}>{teamName("teamA")}</div>
                                            {[["lead","Lead"],["lost","Lost"],["starPass","★ SP"]].map(([field,label])=>{
                                                const active = data[field]?.teamA||false;
                                                const tc = teamColor("teamA");
                                                const col = field==="lost"?lostColor(tc):tc;
                                                return (
                                                    <button key={field}
                                                            style={{ ...btn(), padding:"6px 10px", fontSize:12, background:active?col:C.surface, color:active?"#fff":C.textSecondary, border:`1px solid ${active?col:C.border}`, textAlign:"left" }}
                                                            onClick={()=>onEditJamMeta(period,jam,field,"teamA",!active)}>
                                                        {active?`✓ ${label}`:label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        <div style={{ display:"flex", flexDirection:"column", gap:5, minWidth:100 }}>
                                            <div style={{ fontSize:10, color:C.textSecondary, fontWeight:800, textTransform:"uppercase", letterSpacing:"0.1em", marginBottom:2, textAlign:"center" }}>End</div>
                                            {[["lead","Called Off"],["2min","2 Min"],["injury","Injury"]].map(([value,label])=>{
                                                const active = data.jamEnd===value;
                                                return (
                                                    <button key={value}
                                                            style={{ ...btn(), padding:"6px 10px", fontSize:12, background:active?C.accent:C.surface, color:active?"#fff":C.textSecondary, border:`1px solid ${active?C.accent:C.border}`, textAlign:"center" }}
                                                            onClick={()=>onEditJamMeta(period,jam,"jamEnd",null,active?null:value)}>
                                                        {active?`✓ ${label}`:label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        <div style={{ display:"flex", flexDirection:"column", gap:5 }}>
                                            <div style={{ fontSize:10, color:teamColor("teamB"), fontWeight:800, textTransform:"uppercase", letterSpacing:"0.1em", marginBottom:2, textAlign:"right" }}>{teamName("teamB")}</div>
                                            {[["lead","Lead"],["lost","Lost"],["starPass","★ SP"]].map(([field,label])=>{
                                                const active = data[field]?.teamB||false;
                                                const tc = teamColor("teamB");
                                                const col = field==="lost"?lostColor(tc):tc;
                                                return (
                                                    <button key={field}
                                                            style={{ ...btn(), padding:"6px 10px", fontSize:12, background:active?col:C.surface, color:active?"#fff":C.textSecondary, border:`1px solid ${active?col:C.border}`, textAlign:"right" }}
                                                            onClick={()=>onEditJamMeta(period,jam,field,"teamB",!active)}>
                                                        {active?`✓ ${label}`:label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* Penalties */}
                                    {data.penalties.length===0
                                        ? <div style={{ fontSize:12, color:C.textSecondary, fontStyle:"italic" }}>No penalties this jam</div>
                                        : <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
                                            {data.penalties.map((p,i) => {
                                                const tc = teamColor(p.team);
                                                return (
                                                    <div key={i} style={{ background:C.surface, border:`1px solid ${C.border}`, borderLeft:`4px solid ${tc}`, borderRadius:8, padding:"8px 12px" }}>
                                                        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                                                            <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                                                                <span style={{ fontSize:15, fontWeight:900, color:tc }}>#{p.skater}</span>
                                                                <span style={{ fontSize:11, color:C.textSecondary }}>{teamName(p.team)}</span>
                                                            </div>
                                                            <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                                                                <span style={{ fontSize:18, fontWeight:900, color:C.textPrimary }}>{p.code}</span>
                                                                <span style={{ fontSize:10, color:C.textSecondary }}>{PENALTY_CODES.find(x=>x.code===p.code)?.label}</span>
                                                                <button onClick={()=>setEditing({ period, jam, index:i })}
                                                                        style={{ ...btn(), background:C.surfaceHigh, color:C.textSecondary, fontSize:13, minHeight:40, padding:"0 14px", border:`1px solid ${C.border}` }}>
                                                                    Edit
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    }

                                    {/* Add penalty button */}
                                    <button
                                        style={{ ...btn(), padding:"10px 0", fontSize:13, background:C.surfaceHigh, color:C.textSecondary, border:`1px dashed ${C.border}` }}
                                        onClick={()=>setAdding({ period, jam })}>
                                        + Add Penalty
                                    </button>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {adding && (
                <AddPenaltySheet period={adding.period} jam={adding.jam} jamPenalties={jams[adding.period][adding.jam].penalties}
                                 teams={teams} penaltyCount={penaltyCount} fouledOut={fouledOut}
                                 onAdd={(skater,team,code)=>{ onAddPenalty(adding.period,adding.jam,skater,team,code); setAdding(null); }}
                                 onCancel={()=>setAdding(null)} />
            )}
            {editing && (() => {
                const pen = jams[editing.period][editing.jam].penalties[editing.index];
                return (
                    <CodeSheet team={teams[pen.team]} skater={pen.skater} count={penaltyCount[pen.team]?.[pen.skater]||0} currentCode={pen.code}
                               onSelect={code=>{ onEditPenalty(editing.period,editing.jam,editing.index,code); setEditing(null); }}
                               onRemove={()=>{ onRemovePenalty(editing.period,editing.jam,editing.index); setEditing(null); }}
                               onCancel={()=>setEditing(null)} />
                );
            })()}
        </>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// ROSTER EDITOR
// ════════════════════════════════════════════════════════════════════════════
function RosterEditor({ teamKey, team, onSave, onCancel }) {
    const [raw, setRaw] = useState(team.roster.join("\n"));
    const parsed = parseRoster(raw);

    return (
        <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:300, padding:32 }}>
            <div style={{ width:"100%", maxWidth:400, background:C.surface, borderRadius:16, overflow:"hidden", border:`1px solid ${C.border}` }}>
                <div style={{ padding:"16px 20px", borderBottom:`1px solid ${C.border}`, display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                    <div>
                        <div style={{ fontSize:11, color:team.color, fontWeight:800, textTransform:"uppercase", letterSpacing:"0.1em" }}>Edit Roster</div>
                        <div style={{ fontSize:16, fontWeight:900, color:C.textPrimary }}>{team.name}</div>
                    </div>
                    <button onClick={onCancel} style={{ ...btn(), background:C.surfaceHigh, color:C.textSecondary, padding:"6px 14px", fontSize:13 }}>Cancel</button>
                </div>
                <div style={{ padding:"16px 20px" }}>
          <textarea
              style={{ width:"100%", boxSizing:"border-box", height:180, background:C.surfaceHigh, border:`1px solid ${C.border}`, borderRadius:8, color:C.textPrimary, fontFamily:"inherit", fontSize:14, padding:"10px 12px", outline:"none", resize:"vertical" }}
              value={raw} onChange={e=>setRaw(e.target.value)}
              placeholder="One number per line or comma-separated" />
                    <div style={{ fontSize:12, color:C.textSecondary, marginTop:6, marginBottom:14 }}>{parsed.length} skaters: {parsed.slice(0,6).join(", ")}{parsed.length>6?" …":""}</div>
                    <button
                        style={{ ...btn(), width:"100%", padding:"12px 0", fontSize:14, background:parsed.length>0?team.color:C.surfaceHigh, color:parsed.length>0?"#fff":C.textSecondary }}
                        disabled={parsed.length===0}
                        onClick={()=>onSave(teamKey, parsed)}>
                        Save Roster
                    </button>
                </div>
            </div>
        </div>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// TEAM PANEL
// ════════════════════════════════════════════════════════════════════════════
function TeamPanel({ teamKey, team, currentJam, penaltyCount, fouledOut, updateJam, onTapSkater, onTapJamPenalty, onColorChange, onEditRoster }) {
    const color = team.color;
    const lost = lostColor(color);
    const hasLead = currentJam.lead?.[teamKey]||false;
    const hasLost = currentJam.lost?.[teamKey]||false;
    const leadDisabled = isLeadDisabled(teamKey, currentJam.lead||{}, currentJam.lost||{});
    const isStarPass = currentJam.starPass?.[teamKey]||false;
    // keep the absolute index so a chip can edit exactly that penalty
    const jamPenalties = currentJam.penalties.map((p,index)=>({ ...p, index })).filter(p=>p.team===teamKey);
    const counts = penaltyCount[teamKey]||{};
    const totalCount = Object.values(counts).reduce((a,b)=>a+b,0);

    return (
        <div style={{ display:"flex", flexDirection:"column", height:"100%", padding:"8px 10px", gap:8, boxSizing:"border-box" }}>
            <div style={{ borderTop:`3px solid ${color}`, background:C.surface, borderRadius:10, padding:"10px 14px" }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
                    <div style={{ display:"flex", alignItems:"center", gap:6, flexWrap:"wrap" }}>
                        <div style={{ fontSize:13, fontWeight:900, color }}>{team.name}</div>
                        <label style={{ cursor:"pointer", display:"flex", alignItems:"center", gap:4, background:C.surfaceHigh, border:`1px solid ${C.border}`, borderRadius:6, padding:"3px 8px" }}>
                            <div style={{ width:12, height:12, borderRadius:3, background:color, border:`1px solid ${C.border}` }} />
                            <span style={{ fontSize:10, color:C.textSecondary }}>color</span>
                            <input type="color" value={color} onChange={e=>onColorChange(teamKey,e.target.value)} style={{ width:0, height:0, opacity:0, position:"absolute" }} />
                        </label>
                        <button onClick={()=>onEditRoster(teamKey)} style={{ ...btn(), background:C.surfaceHigh, border:`1px solid ${C.border}`, color:C.textSecondary, fontSize:10, padding:"3px 8px" }}>✏️ roster</button>
                    </div>
                    <div style={{ fontSize:11, color:C.textSecondary }}>{totalCount} total</div>
                </div>
                <div style={{ display:"flex", gap:6 }}>
                    <button style={{ ...btn(), flex:1, padding:"12px 8px", fontSize:13, background:hasLead?color:C.surfaceHigh, color:hasLead?"#fff":leadDisabled?C.border:C.textSecondary, border:`2px solid ${hasLead?color:C.border}`, opacity:leadDisabled&&!hasLead?0.4:1, cursor:leadDisabled?"not-allowed":"pointer" }}
                            onClick={()=>!leadDisabled&&updateJam(j=>({...j,lead:{...j.lead,[teamKey]:!hasLead}}))}>
                        {hasLead?"✓ Lead":"Lead"}
                    </button>
                    <button style={{ ...btn(), flex:1, padding:"12px 8px", fontSize:13, background:hasLost?lost:C.surfaceHigh, color:hasLost?"#fff":C.textSecondary, border:`2px solid ${hasLost?lost:C.border}` }}
                            onClick={()=>updateJam(j=>({...j,lost:{...j.lost,[teamKey]:!hasLost}}))}>
                        {hasLost?"✓ Lost":"Lost"}
                    </button>
                    <button style={{ ...btn(), flex:1, padding:"12px 8px", fontSize:13, background:isStarPass?color:C.surfaceHigh, color:isStarPass?"#fff":C.textSecondary, border:`2px solid ${isStarPass?color:C.border}` }}
                            onClick={()=>updateJam(j=>({...j,starPass:{...j.starPass,[teamKey]:!isStarPass}}))}>
                        {isStarPass?"★ SP ✓":"★ SP"}
                    </button>
                </div>
            </div>

            {/* Roster board: tap a skater → code sheet */}
            <div style={{ flex:1, overflowY:"auto", background:C.surface, borderRadius:10, padding:10 }}>
                <SkaterGrid roster={team.roster} counts={counts} fouledOut={fouledOut[teamKey]||{}}
                            marked={new Set(jamPenalties.map(p=>p.skater))} color={color} onTap={onTapSkater} />
            </div>

            {/* This jam: one-line strip, tap a chip to change its code */}
            <div style={{ display:"flex", alignItems:"center", gap:8, background:C.surface, borderRadius:10, padding:"8px 10px", minHeight:52, boxSizing:"border-box", flexShrink:0 }}>
                <span style={{ fontSize:11, fontWeight:800, color:C.textSecondary, textTransform:"uppercase", letterSpacing:"0.08em", flexShrink:0 }}>This jam</span>
                <div style={{ display:"flex", gap:6, overflowX:"auto", flex:1 }}>
                    {jamPenalties.length===0
                        ? <span style={{ fontSize:13, color:C.textSecondary }}>—</span>
                        : jamPenalties.map(p => (
                            <button key={p.index} onClick={()=>onTapJamPenalty(p.index)}
                                    style={{ ...btn(), flexShrink:0, display:"flex", alignItems:"center", gap:6, padding:"8px 12px", background:C.surfaceHigh, border:`1px solid ${C.border}`, borderLeft:`4px solid ${color}` }}>
                                <span style={{ fontSize:15, fontWeight:900, color }}>#{p.skater}</span>
                                <span style={{ fontSize:15, fontWeight:900, color:C.textPrimary }}>{p.code}</span>
                            </button>
                        ))}
                </div>
            </div>
        </div>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// GAME SCREEN
// ════════════════════════════════════════════════════════════════════════════
function GameScreen({ teams: initialTeams, onFinish }) {
    const [teams, setTeams] = usePersisted(KEY("teams"), initialTeams);
    const [period, setPeriod] = usePersisted(KEY("period"), 1);
    const [jam, setJam] = usePersisted(KEY("jam"), 1);
    const [jams, setJams] = usePersisted(KEY("jams"), { 1:{ 1:emptyJam() } });
    const [sheet, setSheet] = useState(null); // { teamKey, skater, editIndex: number|null }
    const [jamReport, setJamReport] = useState(null);
    const [activeTab, setActiveTab] = useState("wrangling");
    const [halftime, setHalftime] = usePersisted(KEY("halftime"), false);
    const [halftimeTab, setHalftimeTab] = useState("skaters");
    const [editingRoster, setEditingRoster] = useState(null);

    const currentJam = jams[period]?.[jam]||emptyJam();

    const updateJam = updater => setJams(prev => {
        const pd=prev[period]||{}, jd=pd[jam]||emptyJam();
        return { ...prev, [period]:{ ...pd, [jam]:updater(jd) } };
    });

    const handleColorChange = (teamKey, newColor) => setTeams(prev=>({...prev,[teamKey]:{...prev[teamKey],color:newColor}}));

    const handleRosterSave = (teamKey, newRoster) => {
        setTeams(prev=>({...prev,[teamKey]:{...prev[teamKey],roster:newRoster}}));
        setEditingRoster(null);
    };

    const penaltyCount = useCallback(()=>{
        const counts={teamA:{},teamB:{}};
        Object.values(jams).forEach(pj=>Object.values(pj).forEach(j=>j.penalties.forEach(({skater,team})=>{counts[team][skater]=(counts[team][skater]||0)+1;})));
        return counts;
    },[jams])();

    const fouledOut = {
        teamA: Object.fromEntries(Object.entries(penaltyCount.teamA).filter(([,v])=>v>=7)),
        teamB: Object.fromEntries(Object.entries(penaltyCount.teamB).filter(([,v])=>v>=7)),
    };

    const handleSheetSelect = code => {
        const { teamKey, skater, editIndex } = sheet;
        updateJam(j => {
            if (editIndex==null) return { ...j, penalties:[...j.penalties,{ skater, team:teamKey, code }] };
            const penalties = [...j.penalties];
            penalties[editIndex] = { ...penalties[editIndex], code };
            return { ...j, penalties };
        });
        setSheet(null);
    };

    const handleEditPenalty = (p, j, idx, newCode) => {
        setJams(prev=>{
            const pd={...prev[p]}, jd={...pd[j]}, penalties=[...jd.penalties];
            penalties[idx]={...penalties[idx],code:newCode};
            return {...prev,[p]:{...pd,[j]:{...jd,penalties}}};
        });
    };

    const handleRemovePenalty = (p, j, idx) => {
        setJams(prev=>{
            const pd={...prev[p]}, jd={...pd[j]};
            return {...prev,[p]:{...pd,[j]:{...jd,penalties:jd.penalties.filter((_,i)=>i!==idx)}}};
        });
    };

    const handleAddPenaltyToJam = (p, j, skater, team, code) => {
        setJams(prev=>{
            const pd={...prev[p]}, jd={...pd[j]};
            return {...prev,[p]:{...pd,[j]:{...jd,penalties:[...jd.penalties,{skater,team,code}]}}};
        });
    };

    const handleEditJamMeta = (p, j, field, teamKey, value) => {
        setJams(prev=>{
            const pd={...prev[p]}, jd={...pd[j]};
            if (field==="jamEnd") return {...prev,[p]:{...pd,[j]:{...jd,jamEnd:value}}};
            const fieldObj={...jd[field]};
            fieldObj[teamKey]=value;
            return {...prev,[p]:{...pd,[j]:{...jd,[field]:fieldObj}}};
        });
    };

    const doNextJam = () => {
        const snapshot = jams[period]?.[jam]||emptyJam();
        const finalJamData = snapshot.jamEnd ? snapshot : { ...snapshot, jamEnd: computeAutoJamEnd(snapshot) };
        const nextJ = jam+1;
        setJams(prev=>{
            const pd=prev[period]||{};
            return {...prev,[period]:{...pd,[jam]:finalJamData,[nextJ]:pd[nextJ]||emptyJam()}};
        });
        setJam(nextJ);
        setJamReport({ period, jam, jamData:finalJamData });
    };

    // End Period 1 → halftime (reversible, so no confirm). The jam on the clock is
    // finalised like Next Jam does, so the halftime report includes it.
    const endPeriod1 = () => {
        if (jamHasData(currentJam) && !currentJam.jamEnd) updateJam(j=>({ ...j, jamEnd:computeAutoJamEnd(j) }));
        setJamReport(null); setSheet(null); setHalftimeTab("skaters"); setHalftime(true);
    };

    const startPeriod2 = () => {
        setHalftime(false); setPeriod(2); setJam(1);
        setJams(prev=>({...prev,2:{1:emptyJam()}}));
    };

    const endGame = () => {
        if (!window.confirm("End the game and go to the review?")) return;
        onFinish(jams,teams);
    };

    const dismissReport = useCallback(()=>setJamReport(null), []);

    const undoLastPenalty = () => updateJam(j=>({...j,penalties:j.penalties.slice(0,-1)}));

    const history = (
        <JamHistory jams={jams} teams={teams} penaltyCount={penaltyCount} fouledOut={fouledOut} onEditPenalty={handleEditPenalty} onRemovePenalty={handleRemovePenalty} onEditJamMeta={handleEditJamMeta} onAddPenalty={handleAddPenaltyToJam} />
    );

    if (halftime) {
        const jamsPlayed = Object.values(jams[1]||{}).filter(jamHasData).length;
        return (
            <div style={{ height:"100dvh", background:C.bg, display:"flex", flexDirection:"column", overflow:"hidden" }}>
                <div style={{ background:C.surface, borderBottom:`1px solid ${C.border}`, padding:"calc(6px + env(safe-area-inset-top)) 10px 6px", display:"flex", alignItems:"center", gap:8, flexShrink:0 }}>
                    <div style={{ display:"flex", alignItems:"baseline", gap:10, paddingLeft:4 }}>
                        <span style={{ fontSize:20, fontWeight:900, color:C.textPrimary, lineHeight:1 }}>Halftime</span>
                        <span style={{ fontSize:13, color:C.textSecondary }}>P1 · {jamsPlayed} {jamsPlayed===1?"jam":"jams"}</span>
                    </div>
                    <div style={{ flex:1 }} />
                    <SegTabs tabs={[["skaters","Skaters"],["history","Jams"]]} active={halftimeTab} onChange={setHalftimeTab} />
                    <button style={{ ...btn(), marginLeft:12, background:C.surfaceHigh, color:C.textSecondary, border:`1px solid ${C.border}`, minHeight:44, padding:"0 16px", fontSize:13 }} onClick={()=>setHalftime(false)}>
                        ← Period 1
                    </button>
                </div>

                <div style={{ flex:1, display:"flex", flexDirection:"column", overflow:"hidden" }}>
                    {halftimeTab==="skaters"
                        ? <div style={{ flex:1, overflowY:"auto", padding:"16px 20px" }}><SkaterBreakdown jams={jams} teams={teams} showWatch /></div>
                        : history}
                </div>

                <div style={{ background:C.surface, borderTop:`1px solid ${C.border}`, padding:"10px 10px calc(10px + env(safe-area-inset-bottom))", flexShrink:0, display:"flex" }}>
                    <button style={{ ...btn(), flex:1, minHeight:56, fontSize:18, background:C.accent, color:"#fff" }} onClick={startPeriod2}>
                        Start Period 2 →
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div style={{ height:"100dvh", background:C.bg, display:"flex", flexDirection:"column", overflow:"hidden" }}>
            <div style={{ background:C.surface, borderBottom:`1px solid ${C.border}`, padding:"calc(6px + env(safe-area-inset-top)) 10px 6px", display:"flex", alignItems:"center", gap:8, flexShrink:0 }}>
                <div style={{ display:"flex", gap:6, alignItems:"baseline" }}>
                    <span style={{ fontSize:11, color:C.textSecondary, textTransform:"uppercase", letterSpacing:"0.1em" }}>P</span>
                    <span style={{ fontSize:20, fontWeight:900, color:C.textPrimary, lineHeight:1 }}>{period}</span>
                    <span style={{ color:C.border, fontSize:14, margin:"0 2px" }}>·</span>
                    <span style={{ fontSize:11, color:C.textSecondary, textTransform:"uppercase", letterSpacing:"0.1em" }}>J</span>
                    <span style={{ fontSize:20, fontWeight:900, color:C.accent, lineHeight:1 }}>{jam}</span>
                </div>
                <div style={{ flex:1 }} />
                <SegTabs tabs={[["wrangling","🤼 Wrangle"],["history","📋 Jams"]]} active={activeTab} onChange={setActiveTab} />
                {currentJam.penalties.length>0 && (
                    <button style={{ ...btn(), background:"none", color:C.danger, fontSize:13, minHeight:44, padding:"0 16px", border:`1px solid ${C.danger}` }} onClick={undoLastPenalty}>↩ Undo</button>
                )}
                <button style={{ ...btn(), marginLeft:12, background:period===2?C.danger:C.surfaceHigh, color:period===2?"#fff":C.textSecondary, border:`1px solid ${C.border}`, minHeight:44, padding:"0 16px", fontSize:13 }} onClick={period===2?endGame:endPeriod1}>
                    {period===2?"End Game":"End Period 1"}
                </button>
            </div>

            <div style={{ flex:1, position:"relative", display:"flex", flexDirection:"column", overflow:"hidden" }}>
            {activeTab==="wrangling" && (
                <div style={{ flex:1, display:"grid", gridTemplateColumns:"1fr 1fr", overflow:"hidden" }}>
                    {["teamA","teamB"].map(tk=>(
                        <div key={tk} style={{ borderRight:tk==="teamA"?`1px solid ${C.border}`:undefined, overflow:"hidden" }}>
                            <TeamPanel teamKey={tk} team={teams[tk]} currentJam={currentJam} penaltyCount={penaltyCount} fouledOut={fouledOut} updateJam={updateJam}
                                       onTapSkater={skater=>setSheet({ teamKey:tk, skater, editIndex:null })}
                                       onTapJamPenalty={index=>setSheet({ teamKey:tk, skater:currentJam.penalties[index].skater, editIndex:index })}
                                       onColorChange={handleColorChange} onEditRoster={setEditingRoster} />
                        </div>
                    ))}
                </div>
            )}
            {activeTab==="history" && (
                <div style={{ flex:1, display:"flex", flexDirection:"column", overflow:"hidden" }}>
                    {history}
                </div>
            )}
            {jamReport && (
                <JamReport key={`${jamReport.period}-${jamReport.jam}`} period={jamReport.period} jam={jamReport.jam} jamData={jamReport.jamData} teams={teams} onDismiss={dismissReport} />
            )}
            </div>

            {/* Jam bar: how did it end → next jam */}
            <div style={{ background:C.surface, borderTop:`1px solid ${C.border}`, padding:"10px 10px calc(10px + env(safe-area-inset-bottom))", display:"flex", gap:10, alignItems:"stretch", flexShrink:0 }}>
                <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                    <span style={{ fontSize:11, fontWeight:800, color:C.textSecondary, textTransform:"uppercase", letterSpacing:"0.08em", marginRight:4 }}>J{jam} end</span>
                    {[["lead","Called Off"],["2min","2 Min"],["injury","Injury"]].map(([value,label])=>{
                        const active=currentJam.jamEnd===value;
                        return (
                            <button key={value} style={{ ...btn(), alignSelf:"stretch", minHeight:52, padding:"0 16px", fontSize:14, background:active?C.textPrimary:C.surfaceHigh, color:active?"#fff":C.textSecondary, border:`2px solid ${active?C.textPrimary:C.border}` }}
                                    onClick={()=>updateJam(j=>({...j,jamEnd:active?null:value}))}>
                                {label}
                            </button>
                        );
                    })}
                </div>
                <button style={{ ...btn(), flex:1, minHeight:56, fontSize:18, background:C.accent, color:"#fff" }} onClick={doNextJam}>
                    Next Jam →
                </button>
            </div>

            {sheet && (
                <CodeSheet team={teams[sheet.teamKey]} skater={sheet.skater}
                           count={penaltyCount[sheet.teamKey]?.[sheet.skater]||0}
                           currentCode={sheet.editIndex==null ? null : currentJam.penalties[sheet.editIndex]?.code}
                           onSelect={handleSheetSelect}
                           onRemove={()=>{ handleRemovePenalty(period, jam, sheet.editIndex); setSheet(null); }}
                           onCancel={()=>setSheet(null)} />
            )}
            {editingRoster && (
                <RosterEditor teamKey={editingRoster} team={teams[editingRoster]} onSave={handleRosterSave} onCancel={()=>setEditingRoster(null)} />
            )}
        </div>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// SKATER BREAKDOWN — penalties per skater per team; used at halftime and in the
// review's "By Skater" tab. showWatch adds the foul-out watch row (4+ penalties).
// ════════════════════════════════════════════════════════════════════════════
const collectPenalties = jams => {
    const all = [];
    Object.entries(jams).forEach(([p,pj]) => Object.entries(pj).forEach(([j,jd]) =>
        jd.penalties.forEach(pen => all.push({ period:parseInt(p), jam:parseInt(j), ...pen }))));
    return all;
};

function SkaterBreakdown({ jams, teams, showWatch=false }) {
    const all = collectPenalties(jams);
    return (
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:16, alignItems:"start" }}>
            {["teamA","teamB"].map(tk => {
                const tc = teams[tk].color;
                const bySkater = {};
                all.filter(p=>p.team===tk).forEach(p => { (bySkater[p.skater] = bySkater[p.skater] || []).push(p); });
                // whole roster (clean skaters too), plus anyone penalised who was later taken off the roster
                const skaters = [...new Set([...teams[tk].roster, ...Object.keys(bySkater)])].sort(alphanumSort);
                const pensOf = s => bySkater[s] || [];
                const watch = skaters.filter(s=>pensOf(s).length>=4).sort((a,b)=>pensOf(b).length-pensOf(a).length);
                const total = all.filter(p=>p.team===tk).length;
                return (
                    <div key={tk} style={{ display:"flex", flexDirection:"column", gap:8 }}>
                        <div style={{ display:"flex", alignItems:"baseline", gap:8, paddingBottom:6, borderBottom:`2px solid ${tc}` }}>
                            <span style={{ fontSize:15, fontWeight:900, color:tc }}>{teams[tk].name}</span>
                            <span style={{ fontSize:13, color:C.textSecondary }}>{total} {total===1?"penalty":"penalties"}</span>
                        </div>

                        {showWatch && watch.length>0 && (
                            <div style={{ display:"flex", flexDirection:"column", gap:6, paddingBottom:4 }}>
                                <span style={{ fontSize:11, fontWeight:800, color:C.textSecondary, textTransform:"uppercase", letterSpacing:"0.08em" }}>Foul-out watch</span>
                                <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                                    {watch.map(s => {
                                        const n = pensOf(s).length, lvl = penaltyLevel(n);
                                        return (
                                            <span key={s} style={{ display:"flex", alignItems:"baseline", gap:8, padding:"8px 12px", borderRadius:8, background:levelFill(lvl, C.surfaceHigh), border:`2px solid ${lvl?.fill || lvl?.outline || C.border}`, boxShadow:levelEdge(lvl, 1), color:lvl?lvl.fg:C.textPrimary }}>
                                                <span style={{ fontSize:18, fontWeight:900 }}>#{s}</span>
                                                <span style={{ fontSize:13, fontWeight:800 }}>{n>=7?"FOUL OUT":`${n} pen`}</span>
                                            </span>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {skaters.map(s => {
                            const pens = pensOf(s), n = pens.length, lvl = penaltyLevel(n);
                            return (
                                <div key={s} style={{ background:C.surface, border:`1px solid ${C.border}`, borderLeft:`6px solid ${lvl?.fill || lvl?.outline || C.border}`, borderRadius:10, padding:n?"10px 14px":"6px 14px" }}>
                                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:n?6:0 }}>
                                        <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                                            <span style={{ fontSize:20, fontWeight:900, color:tc }}>#{s}</span>
                                            {n>=7 && <span style={{ fontSize:11, fontWeight:800, color:lvl.fg, background:lvl.fill, borderRadius:4, padding:"2px 6px" }}>FOUL OUT</span>}
                                        </div>
                                        <span style={{ fontSize:24, fontWeight:900, fontVariantNumeric:"tabular-nums", minWidth:44, textAlign:"center", padding:"2px 8px", borderRadius:6, background:levelFill(lvl, "transparent"), boxShadow:levelEdge(lvl), color:lvl?lvl.fg:n?C.textPrimary:C.textSecondary }}>{n}</span>
                                    </div>
                                    {n>0 && <div style={{ display:"flex", flexWrap:"wrap", gap:5 }}>
                                        {pens.map((p,i)=>(
                                            <span key={i} style={{ fontSize:12, background:C.surfaceHigh, border:`1px solid ${C.border}`, borderRadius:4, padding:"3px 8px", color:C.textSecondary }}>
                                                <span style={{ color:C.textPrimary, fontWeight:800 }}>{p.code}</span> P{p.period} J{p.jam}
                                            </span>
                                        ))}
                                    </div>}
                                </div>
                            );
                        })}
                    </div>
                );
            })}
        </div>
    );
}

// Segmented tabs used in the game and halftime top bars
function SegTabs({ tabs, active, onChange }) {
    return (
        <div style={{ display:"flex", background:C.surfaceHigh, borderRadius:8, padding:2, gap:2 }}>
            {tabs.map(([id,label])=>(
                <button key={id} style={{ ...btn(), minHeight:44, padding:"0 16px", fontSize:13, background:active===id?C.surface:"transparent", color:active===id?C.textPrimary:C.textSecondary, boxShadow:active===id?"0 1px 3px rgba(0,0,0,0.1)":undefined }} onClick={()=>onChange(id)}>
                    {label}
                </button>
            ))}
        </div>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// REVIEW SCREEN
// ════════════════════════════════════════════════════════════════════════════
function ReviewScreen({ jams, teams, onReset }) {
    const [activeTab, setActiveTab] = useState("jams");
    const [exported, setExported] = usePersisted(KEY("exported"), false);

    // only interrupt when the game would actually be lost
    const handleNewGame = () => {
        if (!exported && !window.confirm("This game hasn't been exported. Discard it and start a new game?")) return;
        onReset();
    };

    const teamColor = k => k==="teamA"?teams.teamA.color:teams.teamB.color;
    const teamName  = k => k==="teamA"?teams.teamA.name:teams.teamB.name;

    const allPenalties = collectPenalties(jams);

    const jamEndLabel = v => v==="lead"?"Called Off":v==="2min"?"2 Min":v==="injury"?"Injury":"—";

    const handleExport = () => {
        const exportData = {
            exportedAt: new Date().toISOString(),
            teams: {
                teamA: { name: teams.teamA.name, color: teams.teamA.color, roster: teams.teamA.roster },
                teamB: { name: teams.teamB.name, color: teams.teamB.color, roster: teams.teamB.roster },
            },
            jams,
            summary: {
                teamA: { totalPenalties: allPenalties.filter(p=>p.team==="teamA").length },
                teamB: { totalPenalties: allPenalties.filter(p=>p.team==="teamB").length },
            }
        };
        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type:"application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const dateStr = new Date().toISOString().slice(0,10);
        a.href = url;
        a.download = `penalty-wrangler-${teams.teamA.name}-vs-${teams.teamB.name}-${dateStr}.json`;
        a.click();
        URL.revokeObjectURL(url);
        setExported(true);
    };

    return (
        <div style={{ minHeight:"100vh", background:C.bg, display:"flex", flexDirection:"column" }}>
            <div style={{ background:C.surface, borderBottom:`1px solid ${C.border}`, padding:"calc(12px + env(safe-area-inset-top)) 24px 12px" }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12 }}>
                    <div>
                        <div style={{ fontSize:11, color:C.accent, fontWeight:800, letterSpacing:"0.15em", textTransform:"uppercase" }}>Post-Game</div>
                        <div style={{ fontSize:22, fontWeight:900, color:C.textPrimary }}>Review</div>
                    </div>
                    <div style={{ display:"flex", gap:8 }}>
                        <button onClick={handleExport} style={{ ...btn(), background:C.accent, color:"#fff", padding:"8px 16px", fontSize:13 }}>⬇ Export JSON</button>
                        <button onClick={handleNewGame} style={{ ...btn(), background:C.surfaceHigh, color:C.textSecondary, border:`1px solid ${C.border}`, padding:"8px 16px", fontSize:13 }}>New Game</button>
                    </div>
                </div>
                <div style={{ display:"flex", gap:16 }}>
                    {["teamA","teamB"].map(tk=>(
                        <div key={tk} style={{ background:C.surfaceHigh, border:`1px solid ${C.border}`, borderLeft:`4px solid ${teamColor(tk)}`, borderRadius:8, padding:"8px 16px", display:"flex", gap:16, alignItems:"center" }}>
                            <div style={{ fontSize:13, color:teamColor(tk), fontWeight:700 }}>{teams[tk].name}</div>
                            <div style={{ fontSize:24, fontWeight:900, color:C.textPrimary }}>{allPenalties.filter(p=>p.team===tk).length}</div>
                            <div style={{ fontSize:12, color:C.textSecondary }}>penalties</div>
                        </div>
                    ))}
                </div>
            </div>

            <div style={{ display:"flex", borderBottom:`1px solid ${C.border}` }}>
                {["jams","skaters"].map(id=>(
                    <button key={id} style={{ ...btn(), flex:1, padding:"12px 0", background:activeTab===id?C.accent:C.surfaceHigh, color:activeTab===id?"#fff":C.textSecondary, fontSize:14, borderRadius:0 }} onClick={()=>setActiveTab(id)}>
                        {id==="jams"?"By Jam":"By Skater"}
                    </button>
                ))}
            </div>

            <div style={{ flex:1, overflowY:"auto", padding:"16px 24px" }}>
                {activeTab==="jams" && (
                    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
                        {Object.entries(jams).flatMap(([p,pj])=>
                            Object.entries(pj).sort(([a],[b])=>parseInt(a)-parseInt(b)).map(([j,jd])=>{
                                if (!jamHasData(jd)) return null;
                                return (
                                    <div key={`${p}-${j}`} style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:10, padding:"10px 14px" }}>
                                        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
                                            <span style={{ fontSize:13, fontWeight:800, color:C.textSecondary }}>P{p} · <span style={{ color:C.accent }}>J{j}</span></span>
                                            <div style={{ display:"flex", gap:5, flexWrap:"wrap", justifyContent:"flex-end" }}>
                                                {["teamA","teamB"].filter(tk=>jd.lead?.[tk]).map(tk=>(
                                                    <span key={tk} style={{ fontSize:10, color:teamColor(tk), border:`1px solid ${teamColor(tk)}`, borderRadius:4, padding:"2px 6px" }}>
                            {jd.jamEnd==="lead"?"✓ Called Off":"Lead"}: {teamName(tk)}
                          </span>
                                                ))}
                                                {["teamA","teamB"].filter(tk=>jd.lost?.[tk]).map(tk=>(
                                                    <span key={`lost-${tk}`} style={{ fontSize:10, color:lostColor(teamColor(tk)), border:`1px solid ${lostColor(teamColor(tk))}`, borderRadius:4, padding:"2px 6px" }}>
                            Lost: {teamName(tk)}
                          </span>
                                                ))}
                                                {jd.jamEnd&&<span style={{ fontSize:10, color:C.textSecondary, border:`1px solid ${C.border}`, borderRadius:4, padding:"2px 6px" }}>{jamEndLabel(jd.jamEnd)}</span>}
                                            </div>
                                        </div>
                                        {jd.penalties.length>0 && (
                                            <div style={{ display:"flex", flexWrap:"wrap", gap:5 }}>
                                                {jd.penalties.map((pen,i)=>{
                                                    const tc=teamColor(pen.team);
                                                    return (
                                                        <div key={i} style={{ background:C.surfaceHigh, borderLeft:`3px solid ${tc}`, borderRadius:5, padding:"3px 8px", display:"flex", gap:5, alignItems:"center" }}>
                                                            <span style={{ fontSize:12, fontWeight:700, color:tc }}>#{pen.skater}</span>
                                                            <span style={{ fontSize:13, fontWeight:900, color:C.textPrimary }}>{pen.code}</span>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>
                )}

                {activeTab==="skaters" && <SkaterBreakdown jams={jams} teams={teams} />}
            </div>
        </div>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// ROOT
// ════════════════════════════════════════════════════════════════════════════
export default function App() {
    const [screen, setScreen] = usePersisted(KEY("screen"), SCREEN.SETUP);
    const [gameData, setGameData] = usePersisted(KEY("gameData"), null);
    const [finalJams, setFinalJams] = usePersisted(KEY("finalJams"), null);
    const [finalTeams, setFinalTeams] = usePersisted(KEY("finalTeams"), null);

    return (
        <div style={{ fontFamily:"'SF Pro Display','Helvetica Neue',system-ui,sans-serif", background:C.bg, minHeight:"100vh" }}>
            {screen===SCREEN.SETUP && <SetupScreen onStart={data=>{ clearKeys(LIVE_KEYS); setGameData(data); setScreen(SCREEN.GAME); }} />}
            {screen===SCREEN.GAME && gameData && (
                <GameScreen teams={gameData} onFinish={(jams,teams)=>{ clearKeys(LIVE_KEYS); setFinalJams(jams); setFinalTeams(teams); setScreen(SCREEN.REVIEW); }} />
            )}
            {screen===SCREEN.REVIEW && finalJams && (
                <ReviewScreen jams={finalJams} teams={finalTeams||gameData} onReset={()=>{ clearKeys(ALL_KEYS); setGameData(null); setFinalJams(null); setFinalTeams(null); setScreen(SCREEN.SETUP); }} />
            )}
        </div>
    );
}