// Marcação estática do HUD (gerada a partir do protótipo; sem dados de usuário).
export const HUD_MARKUP = String.raw`<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">
  <!-- MACHINA sprite sheet. Use: <svg><use href="machina-sprites.svg#ic-mic"/></svg> -->

  <symbol id="ic-mic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"/>
  </symbol>
  <symbol id="ic-chat" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M8 9h8M8 12h5"/>
  </symbol>
  <symbol id="ic-wrench" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
  </symbol>
  <symbol id="ic-grid" viewBox="0 0 24 24" fill="currentColor">
    <rect x="3" y="3" width="5" height="5" rx="1.2"/><rect x="9.5" y="3" width="5" height="5" rx="1.2"/><rect x="16" y="3" width="5" height="5" rx="1.2"/>
    <rect x="3" y="9.5" width="5" height="5" rx="1.2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1.2"/><rect x="16" y="9.5" width="5" height="5" rx="1.2"/>
    <rect x="3" y="16" width="5" height="5" rx="1.2"/><rect x="9.5" y="16" width="5" height="5" rx="1.2"/><rect x="16" y="16" width="5" height="5" rx="1.2"/>
  </symbol>
  <symbol id="ic-gear" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="6.6"/>
    <path d="M12 2.4v3M12 18.6v3M2.4 12h3M18.6 12h3M5.2 5.2l2.1 2.1M16.7 16.7l2.1 2.1M18.8 5.2l-2.1 2.1M7.3 16.7l-2.1 2.1"/>
  </symbol>
  <symbol id="ic-mail" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>
  </symbol>
  <symbol id="ic-filter" viewBox="0 0 24 24" fill="currentColor"><path d="M3 5h18l-7 8v6l-4-2v-4z"/></symbol>
  <symbol id="ic-list" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></symbol>
  <symbol id="ic-send" viewBox="0 0 24 24" fill="currentColor"><path d="M3 11.5 21 3l-8.5 18-2.2-7.3z"/></symbol>
  <symbol id="ic-close" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></symbol>
  <symbol id="ic-bolt" viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></symbol>
  <symbol id="ic-speaker" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>
  </symbol>
  <symbol id="ic-stop" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></symbol>

  <!-- process icons -->
  <symbol id="ic-script" viewBox="0 0 24 24">
    <rect x="3" y="3" width="12.5" height="10.5" rx="4" fill="#3d8fd1"/>
    <rect x="8.5" y="10.5" width="12.5" height="10.5" rx="4" fill="#f2c94c"/>
    <circle cx="7.2" cy="6.6" r="1.1" fill="#0a2238"/><circle cx="16.8" cy="17.4" r="1.1" fill="#0a2238"/>
  </symbol>
  <symbol id="ic-voice" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
    <path d="M3 11v2M6.5 8v8M10 5v14M13.5 8v8M17 10v4M20.5 11v2"/>
  </symbol>
  <symbol id="ic-terminal" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 10l3 3-3 3M12 16h5"/>
  </symbol>
  <symbol id="ic-database" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3 3 7 3s7-1.3 7-3v-6"/>
  </symbol>
  <symbol id="ic-monitor" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M6 12l3-3 2 3 3-4 4 3"/>
  </symbol>
</svg>

<div class="shell"><div class="hud">
 <header class="top">
  <div class="side">
   <span>STATUS: <b id="stTxt">OFFLINE</b> // <b id="stPct">0%</b> ONLINE</span>
   <button class="chip" id="modeChip" type="button" title="Abrir configurações">OFFLINE</button>
   <span id="clk">--:-- --</span><span id="dt">--/--/----</span>
  </div>
  <div class="title-wrap"><div class="title"><h1>M.A.C.H.I.N.A.</h1><p>A.I. COGNITIVE ENGINE // PC SYSTEM OVERVIEW</p></div></div>
  <div class="side"><span>ENCRYPTION CODE: <b id="enc">09AXSK2S</b></span><span>LEVEL 5 CLEARANCE</span></div>
 </header>

 <nav class="ctl-bar" id="pCtl" aria-label="Controles rápidos">
  <button class="qa" type="button" data-act="live" aria-pressed="false" title="Liga o avatar flutuante: a Machina fica ouvindo"><svg aria-hidden="true"><use href="#ic-speaker"/></svg>MODO AO VIVO</button>
  <button class="qa" type="button" data-act="voice"><svg aria-hidden="true"><use href="#ic-mic"/></svg>CHAT DE VOZ</button>
  <button class="qa" type="button" data-act="text"><svg aria-hidden="true"><use href="#ic-chat"/></svg>CHAT</button>
  <button class="qa" type="button" data-act="repair"><svg aria-hidden="true"><use href="#ic-wrench"/></svg>AUTO-REPARO</button>
  <button class="qa" type="button" data-act="apps"><svg aria-hidden="true"><use href="#ic-grid"/></svg>APPS</button>
  <button class="qa" type="button" data-act="settings"><svg aria-hidden="true"><use href="#ic-gear"/></svg>CONFIGURAÇÕES</button>
 </nav>

 <div class="page">
 <div class="main">
  <div class="col">
   <section class="panel" id="pHw"><h2>PC HARDWARE - SYSTEM TELEMETRY</h2>
    <div class="pb"><div class="two">
     <div><div class="lbl">RAM</div><div class="sub" id="ramTx">--</div><canvas class="cv" id="cRam"></canvas></div>
     <div><div class="lbl">VRAM</div><div class="sub" id="vramTx">-- // GPU MEMORY</div><canvas class="cv" id="cVram"></canvas></div>
     <div><div class="lbl">PROCESSES</div><div class="sub" id="thrTx">ACTIVE THREADS: -- // CPU LOAD --</div><canvas class="cv" id="cThr"></canvas></div>
     <div class="rows">
      <div class="r"><div class="lbl">TEMPERATURE</div><div class="bar warn" id="tCpu"><i></i></div><div class="bar warn" id="tGpu"><i></i></div><div class="sub" id="tTx">CPU -- // GPU --</div></div>
      <div class="r" style="margin-top:.5rem"><div class="lbl">DISK / STORAGE</div><div id="disks" class="rows"></div></div>
     </div>
    </div></div>
   </section>
   <section class="panel" id="pProc" style="flex:1"><h2>ACTIVE PROCESSES &amp; MECHA FRAME</h2>
    <div class="pb"><div class="proc">
     <div class="pl" id="procL"></div>
     <div class="rows">
      <div class="lbl">RUNNING PROCESSES</div><div class="rows" id="procR"></div>
      <div class="lbl" style="margin-top:.3rem">GPU SYNAPTIC LOAD</div><div class="rows" id="gpuL"></div>
      <canvas id="cAct" style="height:4.2rem;margin-top:.3rem"></canvas>
     </div>
    </div></div>
   </section>
  </div>

  <div class="col-c">
   <section class="card" id="pThink"><h3>TEMPO GASTO PENSANDO</h3><small>THINKING TIME // COGNITIVE PROCESS</small>
    <div class="trow"><b class="big" id="tt">—</b><canvas id="cTw"></canvas><svg width="22" height="22" style="color:var(--cyan)"><use href="#ic-list"/></svg></div>
    <div class="kv"><span>COMPLEXIDADE // <em id="rd">—</em></span><div class="bar ok" id="rdb" style="--v:0"><i></i></div></div>
    <div class="kv2"><span>RESPOSTAS // <em id="tc">—</em></span><span>1º TOKEN: <em id="lt">—</em></span></div>
   </section>
   <div class="core" id="pCore"><canvas id="net" aria-hidden="true"></canvas><div class="mecha" id="mecha" role="img" aria-label="Avatar 3D da Machina"></div></div>
   <section class="card" id="pTok"><h3>INFORMAÇÃO DE TOKENS DE IA GASTOS</h3><small>AI TOKEN CONS. // CONSUMPTION</small>
    <div class="kv2" style="margin-bottom:.2rem"><span>TOTAL TOKENS: <em id="tTot">—</em> // INPUT: <em class="c" id="tIn" style="color:var(--cyan)">—</em> // OUTPUT: <em id="tOut">—</em></span></div>
    <div class="tk"><canvas id="cTok"></canvas><div class="ring" id="ring"><svg><use href="#ic-bolt"/></svg></div></div>
    <div class="kv2"><span>VELOCIDADE // <em id="tRate">—</em></span><span>PARTE GERADA: <em id="tEff">—</em></span></div>
   </section>
  </div>

  <div class="col">
   <section class="panel" id="pNews"><h2>GLOBAL NEWS TELEMETRY &amp; WORLD MATRIX<span class="chip">DEMO</span></h2>
    <div class="pb"><div class="globe-box" id="gbox">
     <svg class="links" viewBox="0 0 100 100" preserveAspectRatio="none"><g stroke="rgba(79,227,255,.55)" stroke-width=".35" fill="none" vector-effect="non-scaling-stroke">
      <path d="M22 33 L33 40"/><path d="M44 13 L47 28"/><path d="M80 15 L66 32"/><path d="M82 45 L70 45"/><path d="M26 80 L36 68"/><path d="M80 82 L68 68"/></g></svg>
     <canvas id="globe" aria-label="Globo holográfico"></canvas>
     <div class="tags" id="tags" style="display:contents"></div>
    </div></div>
   </section>
   <section class="panel" id="pMkt"><h2>GLOBAL FINANCIAL MARKETS // STOCK EXCHANGE<span class="chip">DEMO</span></h2>
    <div class="pb"><div class="mk"><div id="mkRows"></div><canvas id="cMk" style="height:7rem"></canvas></div></div>
   </section>
   <section class="panel" id="pCal"><h2>CALENDAR &amp; SCHEDULE // IMPORTANT EVENTS<span class="chip">DEMO</span></h2>
    <div class="pb"><div class="cal"><div class="g" id="calG"></div><div class="ev-l" id="evL"></div></div></div>
   </section>
  </div>
 </div>

 <div class="bottom">
  <section class="panel" id="pVoice"><h2>MACHINA VOICE INTERACTION: SPEAKING // LISTENING<span class="chip state" id="vState">PARADA</span><button class="chip mute" id="vMute" type="button" data-act="mute" aria-pressed="false" hidden>MUTAR</button></h2>
   <p class="verr" id="vErr" role="alert" hidden></p>
   <div class="pb" style="gap:.3rem"><canvas class="wave" id="cWave"></canvas><div class="axis" id="axis"></div></div>
  </section>
  <section class="panel" id="pMail"><h2>EMAIL INBOX // COMMUNICATIONS<span class="chip">DEMO</span><svg class="ico-s" style="margin-left:0"><use href="#ic-mail"/></svg></h2>
   <div class="pb"><div class="mail" id="mail"></div></div>
  </section>
 </div>
 </div>
</div></div>`;
