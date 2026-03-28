import { useState, useEffect, useRef, useCallback } from "react";
import Head from "next/head";

// ─── Constants ───
const AREAS = [
  { id: 1, name: "질환·병태생리", icon: "🫀" },
  { id: 2, name: "사정·핵심간호술기", icon: "🩺" },
  { id: 3, name: "약물·처방", icon: "💊" },
  { id: 4, name: "환자안전·의사소통", icon: "🗣️" },
];

const TIMER_WARNING = 2700; // 45분
const TIMER_SOFT_BLOCK = 3000; // 50분 - 입력 차단
const TIMER_HARD_BLOCK = 3600; // 60분 - 완전 종료

function parseAreaTag(text) {
  const areaMatch = text.match(/\[AREA:(\d)\]/);
  const completeMatch = text.match(/\[COMPLETE\]/);
  const cleanText = text.replace(/\[AREA:\d\]/g, "").replace(/\[COMPLETE\]/g, "").trim();
  return { area: areaMatch ? parseInt(areaMatch[1]) : null, isComplete: !!completeMatch, cleanText };
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function getTimestamp() { return new Date().toISOString(); }

// ─── Main Component ───
export default function PrelearningChat({ systemPrompt, scenarioNum, scenarioTitle }) {
  const [phase, setPhase] = useState("login");
  const [studentCode, setStudentCode] = useState("");
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [currentArea, setCurrentArea] = useState(1);
  const [areasReached, setAreasReached] = useState(new Set());
  const [isComplete, setIsComplete] = useState(false);
  const [isSoftBlocked, setIsSoftBlocked] = useState(false);
  const [isHardBlocked, setIsHardBlocked] = useState(false);
  const [turnCount, setTurnCount] = useState(0);
  const [totalTokens, setTotalTokens] = useState({ input: 0, output: 0 });
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sessionStartTime, setSessionStartTime] = useState(null);
  const [error, setError] = useState(null);
  const [adminPw, setAdminPw] = useState("");
  const [sessions, setSessions] = useState([]);
  const [adminAuth, setAdminAuth] = useState(false);
  const chatEndRef = useRef(null);
  const timerRef = useRef(null);
  const inputRef = useRef(null);

  // Timer
  useEffect(() => {
    if (phase === "chat" && !isComplete && !isHardBlocked) {
      timerRef.current = setInterval(() => {
        setElapsedSeconds(p => {
          const next = p + 1;
          if (next >= TIMER_SOFT_BLOCK && !isSoftBlocked) setIsSoftBlocked(true);
          if (next >= TIMER_HARD_BLOCK) { setIsHardBlocked(true); clearInterval(timerRef.current); }
          return next;
        });
      }, 1000);
    }
    return () => clearInterval(timerRef.current);
  }, [phase, isComplete, isHardBlocked]);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, isLoading]);
  useEffect(() => { if (!isLoading && phase === "chat") inputRef.current?.focus(); }, [isLoading, phase]);

  // Soft block → show end screen after 60 min
  useEffect(() => {
    if (isHardBlocked && phase === "chat") {
      setTimeout(() => setPhase("complete"), 1000);
    }
  }, [isHardBlocked]);

  const callAPI = async (conversationMessages) => {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: conversationMessages, system: systemPrompt }),
    });
    if (!response.ok) { const err = await response.json().catch(() => ({})); throw new Error(err?.error || `서버 오류: ${response.status}`); }
    const data = await response.json();
    const textContent = data.content?.filter(c => c.type === "text").map(c => c.text).join("") || "";
    return { text: textContent, inputTokens: data.usage?.input_tokens || 0, outputTokens: data.usage?.output_tokens || 0 };
  };

  const saveSession = async (sessionData) => {
    try { await fetch("/api/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sessionData) }); } catch (e) { console.error("Save error:", e); }
  };

  // ─── Start Chat ───
  const startChat = async () => {
    if (!studentCode.trim()) return;
    setPhase("chat");
    setSessionStartTime(getTimestamp());
    setIsLoading(true);
    setError(null);
    try {
      const initMsg = [{ role: "user", content: "안녕하세요! 사전학습 시작할게요." }];
      const result = await callAPI(initMsg);
      const parsed = parseAreaTag(result.text);
      if (parsed.area) { setCurrentArea(parsed.area); setAreasReached(new Set([parsed.area])); }
      setMessages([{ role: "assistant", content: parsed.cleanText, timestamp: getTimestamp(), area: parsed.area || 1 }]);
      setTotalTokens({ input: result.inputTokens, output: result.outputTokens });
      setAreasReached(new Set([1]));
    } catch (err) { setError(err.message); } finally { setIsLoading(false); }
  };

  // ─── Send Message ───
  const sendMessage = async () => {
    if (!inputText.trim() || isLoading || isComplete || isSoftBlocked) return;
    const userMsg = { role: "user", content: inputText.trim(), timestamp: getTimestamp() };
    const newMsgs = [...messages, userMsg];
    setMessages(newMsgs);
    setInputText("");
    setTurnCount(p => p + 1);
    setIsLoading(true);
    setError(null);
    try {
      const apiMsgs = newMsgs.map(m => ({ role: m.role, content: m.role === "assistant" ? `[AREA:${m.area || currentArea}]${m.content}` : m.content }));
      const fullMsgs = [{ role: "user", content: "안녕하세요! 사전학습 시작할게요." }, ...apiMsgs];
      const result = await callAPI(fullMsgs);
      const parsed = parseAreaTag(result.text);
      let newArea = currentArea;
      if (parsed.area) { newArea = parsed.area; setCurrentArea(parsed.area); setAreasReached(p => new Set([...p, parsed.area])); }
      if (parsed.isComplete) { setIsComplete(true); setAreasReached(new Set([1,2,3,4])); }
      const aiMsg = { role: "assistant", content: parsed.cleanText, timestamp: getTimestamp(), area: newArea, isComplete: parsed.isComplete };
      const updatedMsgs = [...newMsgs, aiMsg];
      setMessages(updatedMsgs);
      setTotalTokens(p => ({ input: p.input + result.inputTokens, output: p.output + result.outputTokens }));
      await saveSession({
        studentCode, scenarioNum, startTime: sessionStartTime, lastUpdateTime: getTimestamp(),
        turnCount: turnCount + 1, areasReached: [...(parsed.isComplete ? [1,2,3,4] : [...areasReached, ...(parsed.area ? [parsed.area] : [])])],
        isComplete: parsed.isComplete, totalTokens: { input: totalTokens.input + result.inputTokens, output: totalTokens.output + result.outputTokens },
        messages: updatedMsgs.map(m => ({ role: m.role, content: m.content, timestamp: m.timestamp, area: m.area })),
      });
      if (parsed.isComplete) { clearInterval(timerRef.current); setTimeout(() => setPhase("complete"), 2000); }
    } catch (err) { setError(err.message); } finally { setIsLoading(false); }
  };

  const handleKeyDown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } };

  const loadSessions = async () => {
    try {
      const res = await fetch(`/api/sessions?password=${encodeURIComponent(adminPw)}`);
      if (!res.ok) { alert("비밀번호가 틀렸습니다."); return; }
      setSessions((await res.json()).sessions || []); setAdminAuth(true);
    } catch (e) { alert("서버 연결 오류"); }
  };

  const exportCSV = () => {
    if (sessions.length === 0) return;
    const rows = [["참여자코드","시나리오","시작시간","종료시간","턴수","도달영역","완료여부","입력토큰","출력토큰","대화내용"]];
    sessions.forEach(s => {
      const dlg = s.messages.map(m => `[${m.role==="user"?"학생":"AI"}] ${m.content}`).join(" | ");
      rows.push([s.studentCode, s.scenarioNum, s.startTime, s.lastUpdateTime, s.turnCount, s.areasReached.join(","), s.isComplete?"완료":"진행중", s.totalTokens.input, s.totalTokens.output, `"${dlg.replace(/"/g,'""')}"`]);
    });
    const blob = new Blob(["\uFEFF" + rows.map(r=>r.join(",")).join("\n")], {type:"text/csv;charset=utf-8;"});
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `prelearning-s${scenarioNum}-${new Date().toISOString().split("T")[0]}.csv`; a.click();
  };

  const c = { bg:"#F7F6F3", card:"#FFFFFF", pri:"#1B4965", priL:"#E3EDF5", priM:"#2C6E94", acc:"#C4956A", txt:"#2C2C2C", txM:"#6B6B6B", txL:"#999", bdr:"#E5E2DC", sh:"0 1px 3px rgba(0,0,0,0.06)", shM:"0 4px 12px rgba(0,0,0,0.08)" };

  const inputBlocked = isLoading || isComplete || isSoftBlocked;

  // ─── LOGIN ───
  if (phase === "login") {
    return (<>
      <Head><title>사전학습 AI — 시나리오 {scenarioNum}</title><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" /></Head>
      <div style={{minHeight:"100vh",background:c.bg,display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'Apple SD Gothic Neo','Malgun Gothic',sans-serif",padding:20}}>
        <div style={{width:"100%",maxWidth:440,background:c.card,borderRadius:16,padding:"40px 32px",boxShadow:c.shM,border:`1px solid ${c.bdr}`}}>
          <div style={{textAlign:"center",marginBottom:32}}>
            <div style={{width:56,height:56,borderRadius:14,background:c.priL,display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 16px",fontSize:28}}>📚</div>
            <h1 style={{fontSize:22,fontWeight:700,color:c.txt,margin:"0 0 6px"}}>사전학습 AI</h1>
            <p style={{fontSize:14,color:c.txM,margin:"0 0 4px"}}>시나리오 {scenarioNum}: {scenarioTitle}</p>
            <p style={{fontSize:12,color:c.txL,margin:0}}>적응형 프리브리핑 활동</p>
          </div>
          <div style={{marginBottom:24}}>
            <label style={{display:"block",fontSize:13,fontWeight:600,color:c.txt,marginBottom:6}}>참여자 코드</label>
            <input type="text" value={studentCode}
              onChange={e=>{const v=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"");if(v.length<=3)setStudentCode(v)}}
              placeholder="예: P01"
              style={{width:"100%",padding:"12px 14px",border:`1.5px solid ${c.bdr}`,borderRadius:10,fontSize:15,color:c.txt,background:c.bg,outline:"none",boxSizing:"border-box",letterSpacing:"2px",fontWeight:600}} />
            <p style={{fontSize:12,color:c.txM,margin:"6px 0 0"}}>OT에서 배정받은 코드를 입력하세요</p>
          </div>
          <div style={{background:c.priL,borderRadius:10,padding:"14px 16px",marginBottom:24,border:`1px solid #C8D9E8`}}>
            <p style={{fontSize:13,color:c.pri,margin:0,lineHeight:1.5}}>
              <b>활동 안내</b><br/>
              AI 학습 파트너가 선배 간호사 역할로 여러분의 학습을 도와줍니다. 4개 영역을 순서대로 학습하며, 궁금한 것을 자유롭게 질문하세요. 활동 시간은 50분입니다.
            </p>
          </div>
          <button onClick={startChat} disabled={!studentCode.trim()}
            style={{width:"100%",padding:14,border:"none",borderRadius:10,background:!studentCode.trim()?c.bdr:c.pri,color:!studentCode.trim()?c.txL:"#fff",fontSize:15,fontWeight:700,cursor:!studentCode.trim()?"default":"pointer"}}>
            사전학습 시작하기
          </button>
          <div style={{textAlign:"center",marginTop:20}}>
            <button onClick={()=>setPhase("admin")} style={{background:"none",border:"none",color:c.txL,fontSize:12,cursor:"pointer",textDecoration:"underline"}}>관리자</button>
          </div>
        </div>
      </div>
    </>);
  }

  // ─── ADMIN ───
  if (phase === "admin") {
    return (<>
      <Head><title>관리자 — 사전학습 S{scenarioNum}</title></Head>
      <div style={{minHeight:"100vh",background:c.bg,fontFamily:"'Apple SD Gothic Neo','Malgun Gothic',sans-serif",padding:24}}>
        <div style={{maxWidth:900,margin:"0 auto"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:24}}>
            <h1 style={{fontSize:20,fontWeight:700,color:c.txt,margin:0}}>📊 관리자 — 사전학습 시나리오 {scenarioNum}</h1>
            <button onClick={()=>{setPhase("login");setAdminAuth(false);setAdminPw("")}} style={{padding:"8px 16px",background:c.card,color:c.txt,border:`1px solid ${c.bdr}`,borderRadius:8,fontSize:13,cursor:"pointer"}}>돌아가기</button>
          </div>
          {!adminAuth ? (
            <div style={{maxWidth:360,margin:"60px auto",background:c.card,borderRadius:12,padding:"32px 24px",border:`1px solid ${c.bdr}`,boxShadow:c.shM}}>
              <label style={{display:"block",fontSize:13,fontWeight:600,color:c.txt,marginBottom:6}}>관리자 비밀번호</label>
              <input type="password" value={adminPw} onChange={e=>setAdminPw(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")loadSessions()}} placeholder="비밀번호 입력"
                style={{width:"100%",padding:"12px 14px",border:`1.5px solid ${c.bdr}`,borderRadius:10,fontSize:15,color:c.txt,background:c.bg,outline:"none",boxSizing:"border-box",marginBottom:16}} />
              <button onClick={loadSessions} style={{width:"100%",padding:12,background:c.pri,color:"#fff",border:"none",borderRadius:10,fontSize:14,fontWeight:600,cursor:"pointer"}}>로그인</button>
            </div>
          ) : (
            <>
              <div style={{display:"flex",gap:8,marginBottom:16}}>
                <button onClick={exportCSV} style={{padding:"8px 16px",background:c.pri,color:"#fff",border:"none",borderRadius:8,fontSize:13,fontWeight:600,cursor:"pointer"}}>CSV 다운로드</button>
                <button onClick={loadSessions} style={{padding:"8px 16px",background:c.card,color:c.txt,border:`1px solid ${c.bdr}`,borderRadius:8,fontSize:13,cursor:"pointer"}}>새로고침</button>
                <span style={{fontSize:13,color:c.txM,alignSelf:"center"}}>총 {sessions.length}건</span>
              </div>
              {sessions.length===0 ? (<div style={{textAlign:"center",padding:60,color:c.txM}}>아직 저장된 대화가 없습니다.</div>) : (
                <div style={{display:"flex",flexDirection:"column",gap:12}}>
                  {sessions.map((s,i)=>(<div key={i} style={{background:c.card,borderRadius:12,padding:"16px 20px",border:`1px solid ${c.bdr}`,boxShadow:c.sh}}>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
                      <span style={{fontWeight:700,fontSize:15,color:c.pri}}>{s.studentCode}</span>
                      <span style={{fontSize:12,fontWeight:600,padding:"3px 10px",borderRadius:20,background:s.isComplete?"#E8F5E9":"#FFF3E0",color:s.isComplete?"#2E7D32":"#E65100"}}>{s.isComplete?"✓ 완료":"진행중"}</span>
                    </div>
                    <div style={{display:"flex",gap:20,fontSize:13,color:c.txM,flexWrap:"wrap"}}>
                      <span>턴: <b style={{color:c.txt}}>{s.turnCount}</b></span>
                      <span>영역: <b style={{color:c.txt}}>{s.areasReached?.join(",")}</b></span>
                      <span>토큰: <b style={{color:c.txt}}>{(s.totalTokens?.input||0)+(s.totalTokens?.output||0)}</b></span>
                    </div>
                  </div>))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>);
  }

  // ─── COMPLETE ───
  if (phase === "complete") {
    return (<>
      <Head><title>사전학습 완료</title></Head>
      <div style={{minHeight:"100vh",background:c.bg,display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'Apple SD Gothic Neo','Malgun Gothic',sans-serif",padding:20}}>
        <div style={{width:"100%",maxWidth:440,background:c.card,borderRadius:16,padding:"48px 32px",boxShadow:c.shM,textAlign:"center",border:`1px solid ${c.bdr}`}}>
          <div style={{width:64,height:64,borderRadius:16,background:"#E8F5E9",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 20px",fontSize:32}}>✅</div>
          <h1 style={{fontSize:22,fontWeight:700,color:c.txt,marginBottom:8}}>사전학습 완료!</h1>
          <p style={{fontSize:14,color:c.txM,lineHeight:1.6,marginBottom:24}}>시나리오 {scenarioNum} 사전학습을 마쳤습니다.<br/>대화 내용은 자동 저장되었습니다.</p>
          <div style={{background:c.bg,borderRadius:12,padding:"16px 20px",marginBottom:24,border:`1px solid ${c.bdr}`}}>
            <div style={{display:"flex",justifyContent:"space-around",fontSize:13}}>
              <div><div style={{color:c.txM,marginBottom:4}}>대화 턴</div><div style={{fontWeight:700,fontSize:18,color:c.pri}}>{turnCount}</div></div>
              <div><div style={{color:c.txM,marginBottom:4}}>소요 시간</div><div style={{fontWeight:700,fontSize:18,color:c.pri}}>{formatTime(elapsedSeconds)}</div></div>
              <div><div style={{color:c.txM,marginBottom:4}}>도달 영역</div><div style={{fontWeight:700,fontSize:18,color:c.pri}}>{areasReached.size}/4</div></div>
            </div>
          </div>
          {turnCount < 10 && <p style={{fontSize:13,color:"#E65100",marginBottom:12}}>⚠ 대화 턴이 10회 미만입니다. 조별 공유에서 추가 학습 내용을 나눠주세요.</p>}
          <p style={{fontSize:13,color:c.txM}}>조별 공유 시간이 시작됩니다.</p>
        </div>
      </div>
    </>);
  }

  // ─── CHAT ───
  return (<>
    <Head><title>사전학습 AI — S{scenarioNum} {studentCode}</title><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" /></Head>
    <div style={{height:"100vh",display:"flex",flexDirection:"column",background:c.bg,fontFamily:"'Apple SD Gothic Neo','Malgun Gothic',sans-serif"}}>
      {/* Header */}
      <div style={{background:c.card,borderBottom:`1px solid ${c.bdr}`,padding:"12px 20px",boxShadow:c.sh,flexShrink:0}}>
        <div style={{maxWidth:720,margin:"0 auto",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div style={{display:"flex",alignItems:"center",gap:10}}>
            <div style={{width:36,height:36,borderRadius:10,background:c.priL,display:"flex",alignItems:"center",justifyContent:"center",fontSize:18}}>📚</div>
            <div>
              <div style={{fontSize:14,fontWeight:700,color:c.txt}}>사전학습 AI — 시나리오 {scenarioNum}</div>
              <div style={{fontSize:11,color:c.txM}}>{studentCode} · {scenarioTitle}</div>
            </div>
          </div>
          <div style={{display:"flex",alignItems:"center",gap:16,fontSize:12,color:elapsedSeconds>=TIMER_SOFT_BLOCK?"#C62828":elapsedSeconds>=TIMER_WARNING?c.acc:c.txM}}>
            <span style={{fontVariantNumeric:"tabular-nums",fontWeight:elapsedSeconds>=TIMER_WARNING?700:400}}>⏱ {formatTime(elapsedSeconds)}</span>
            <span style={{color:turnCount>=10?"#2E7D32":c.txM,fontWeight:turnCount>=10?600:400}}>턴 {turnCount}{turnCount>=10?" ✓":"/10"}</span>
          </div>
        </div>
      </div>

      {/* Area Progress */}
      <div style={{background:c.card,borderBottom:`1px solid ${c.bdr}`,padding:"10px 20px",flexShrink:0}}>
        <div style={{maxWidth:720,margin:"0 auto",display:"flex",gap:6}}>
          {AREAS.map(area=>{
            const isAct=currentArea===area.id, isR=areasReached.has(area.id);
            return (<div key={area.id} style={{flex:1,padding:"8px 0",borderRadius:8,textAlign:"center",background:isAct?c.priL:isR?"#EDF2F7":c.bg,border:`1.5px solid ${isAct?c.pri:isR?"#B0C4DE":c.bdr}`}}>
              <div style={{fontSize:14,marginBottom:2}}>{area.icon}</div>
              <div style={{fontSize:10,fontWeight:isAct?700:500,color:isAct?c.pri:isR?c.priM:c.txL}}>{area.name}</div>
            </div>);
          })}
        </div>
      </div>

      {/* Messages */}
      <div style={{flex:1,overflow:"auto",padding:"16px 20px"}}>
        <div style={{maxWidth:720,margin:"0 auto",display:"flex",flexDirection:"column",gap:12}}>
          {messages.map((msg,i)=>{
            const isU=msg.role==="user";
            const prev=messages[i-1];
            const showBadge=!isU&&msg.area&&(!prev||prev.area!==msg.area);
            return (<div key={i}>
              {showBadge&&(<div style={{textAlign:"center",margin:"8px 0 12px"}}><span style={{fontSize:12,fontWeight:600,color:c.pri,background:c.priL,padding:"4px 14px",borderRadius:20,border:"1px solid #B0C4DE"}}>{AREAS.find(a=>a.id===msg.area)?.icon} 영역 {msg.area}: {AREAS.find(a=>a.id===msg.area)?.name}</span></div>)}
              <div style={{display:"flex",justifyContent:isU?"flex-end":"flex-start",alignItems:"flex-end",gap:8}}>
                {!isU&&<div style={{width:32,height:32,borderRadius:10,background:c.priL,display:"flex",alignItems:"center",justifyContent:"center",fontSize:16,flexShrink:0}}>👩‍⚕️</div>}
                <div style={{maxWidth:"75%",padding:"12px 16px",borderRadius:isU?"16px 16px 4px 16px":"16px 16px 16px 4px",background:isU?c.pri:c.card,color:isU?"#fff":c.txt,fontSize:14,lineHeight:1.65,boxShadow:c.sh,border:isU?"none":`1px solid ${c.bdr}`,whiteSpace:"pre-wrap",wordBreak:"break-word"}}>{msg.content}</div>
              </div>
            </div>);
          })}
          {isLoading&&(<div style={{display:"flex",gap:8,alignItems:"flex-end"}}><div style={{width:32,height:32,borderRadius:10,background:c.priL,display:"flex",alignItems:"center",justifyContent:"center",fontSize:16}}>👩‍⚕️</div><div style={{padding:"14px 18px",borderRadius:"16px 16px 16px 4px",background:c.card,border:`1px solid ${c.bdr}`,boxShadow:c.sh}}><div style={{display:"flex",gap:4}}>{[0,1,2].map(i=><div key={i} style={{width:7,height:7,borderRadius:"50%",background:c.txL,animation:"bounce 1.2s infinite",animationDelay:`${i*0.15}s`}}/>)}</div></div></div>)}
          {error&&(<div style={{textAlign:"center",padding:"12px 16px",background:"#FFF5F5",border:"1px solid #FFD0D0",borderRadius:10,fontSize:13,color:"#C62828"}}>오류: {error}<br/><button onClick={()=>setError(null)} style={{marginTop:6,padding:"4px 12px",background:"#C62828",color:"#fff",border:"none",borderRadius:6,fontSize:12,cursor:"pointer"}}>닫기</button></div>)}
          <div ref={chatEndRef}/>
        </div>
      </div>

      {/* Input */}
      <div style={{background:c.card,borderTop:`1px solid ${c.bdr}`,padding:"12px 20px 16px",flexShrink:0}}>
        <div style={{maxWidth:720,margin:"0 auto"}}>
          {isComplete ? (
            <div style={{textAlign:"center",padding:12,color:c.pri,fontSize:14,fontWeight:600}}>✅ 4개 영역 사전학습이 모두 완료되었습니다!</div>
          ) : isSoftBlocked ? (
            <div style={{textAlign:"center",padding:12,color:"#C62828",fontSize:14,fontWeight:600}}>⏰ 50분이 경과하여 AI 대화가 종료되었습니다. 조별 공유를 시작하세요.<br/><span style={{fontSize:12,color:c.txM,fontWeight:400}}>대화 내용은 위에서 확인할 수 있습니다.</span></div>
          ) : elapsedSeconds >= TIMER_WARNING ? (
            <div style={{textAlign:"center",padding:12,color:c.acc,fontSize:14,fontWeight:600}}>⏰ 45분이 경과했습니다. 남은 영역을 마무리해 주세요.</div>
          ) : null}
          <div style={{display:"flex",gap:8,alignItems:"flex-end"}}>
            <textarea ref={inputRef} value={inputText} onChange={e=>setInputText(e.target.value)} onKeyDown={handleKeyDown}
              placeholder={inputBlocked?(isSoftBlocked?"활동 시간이 종료되었습니다":"사전학습이 완료되었습니다"):"선배 간호사에게 궁금한 것을 질문하세요..."}
              disabled={inputBlocked} rows={1}
              style={{flex:1,padding:"12px 14px",border:`1.5px solid ${c.bdr}`,borderRadius:12,fontSize:14,color:c.txt,background:inputBlocked?"#F5F5F5":c.bg,outline:"none",resize:"none",lineHeight:1.5,boxSizing:"border-box",minHeight:44,maxHeight:120}}
              onInput={e=>{e.target.style.height="auto";e.target.style.height=Math.min(e.target.scrollHeight,120)+"px"}} />
            <button onClick={sendMessage} disabled={!inputText.trim()||inputBlocked}
              style={{width:44,height:44,borderRadius:12,border:"none",background:(!inputText.trim()||inputBlocked)?c.bdr:c.pri,color:"#fff",fontSize:18,cursor:(!inputText.trim()||inputBlocked)?"default":"pointer",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>↑</button>
          </div>
        </div>
      </div>
      <style jsx global>{`@keyframes bounce{0%,60%,100%{transform:translateY(0)}30%{transform:translateY(-5px)}}`}</style>
    </div>
  </>);
}
