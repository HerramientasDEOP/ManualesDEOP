/* =========================================================================
   Panel admin · Votaciones (Premios del Parche).
   - Mando de control: iniciar / cerrar cada categoría, quién entró, quién votó.
   - Presentación a pantalla completa: redoblante, podio, empate con ruleta de retos y final.
   - Configuración: borrar votos o reiniciar todo para hacer pruebas.
   Usa window.AdminApp ({ api, ejecutar, esc }) del script principal del panel.
   ========================================================================= */
(function () {
  'use strict';
  const App = window.AdminApp;
  const $ = id => document.getElementById(id);
  const { api, esc } = App;
  const REFRESCO_MS = 5000;   // solo el admin consulta así de seguido
  const FOTOS = '../Recursos/Premios/';
  const SOLO = { h:'Solo hombres', m:'Solo mujeres', golden:'Menos de un año' };
  const RETOS = ['Batalla de aura', 'Improvisación en trova', 'Duelo de baile', 'Karaoke de villancico',
    'Discurso de aceptación de 30 segundos', 'Imita a alguien del equipo', 'Pasarela navideña', 'Piedra, papel o tijera (a 3)'];

  let datos = null, timer = null, verConteo = false, ocupado = false;

  const iniciales = n => { const w = String(n || '').split(/\s+/).filter(Boolean); return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '').slice(0, 2)).toUpperCase(); };
  const avatar = (p, tam) => `<span class="pv-ava" style="--h:${(p.id * 47) % 360};${tam ? `--s:${tam}` : ''}"><b>${esc(iniciales(p.corto))}</b><img src="${FOTOS}${esc(p.foto)}" alt="" onerror="this.remove()"></span>`;
  const persona = id => datos.participantes.find(p => p.id === id);
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const hora = ms => { if (!ms) return '—'; const d = new Date(ms - 5 * 3600 * 1000); return `${d.getUTCDate()} ${MESES[d.getUTCMonth()]}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
  function hace(ms){
    if (!ms) return '—';
    const s = Math.max(0, Math.round((datos.ahora_ms - ms) / 1000));
    if (s < 60) return `hace ${s} s`;
    if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
    return hora(ms);
  }
  function duracion(ms){ const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

  /* ---------------- Carga y refresco ---------------- */
  function cargar(){ return api('/admin/premios').then(d => { datos = d; pintar(); }); }
  function errorCarga(err){
    if (err && (err.error === 'ruta_no_existe' || err.error === 'error_servidor'))
      $('pvCuerpo').innerHTML = `<div class="ad-panel ad-empty">Falta preparar el servidor: pega <strong>api/migracion_premios.sql</strong> en la consola de D1 y luego <strong>api/worker.js</strong> en el Worker manuales-api → Deploy.</div>`;
  }
  document.querySelectorAll('[data-ad-tab]').forEach(t => t.addEventListener('click', () => {
    clearInterval(timer);
    if (t.dataset.adTab !== 'premios') return;
    App.ejecutar(() => cargar().catch(err => { errorCarga(err); throw err; }));
    timer = setInterval(() => {
      if ($('adPremios').hidden || document.hidden || ocupado || !$('pvShow').hidden) return;
      cargar().catch(() => {});
    }, REFRESCO_MS);
  }));

  /* ---------------- Dibujo del panel ---------------- */
  function pintar(){
    const e = datos.estado, cats = datos.categorias, ps = datos.participantes;
    const actual = cats.find(c => c.id === e.categoria) || null;
    const conNombre = ps.filter(p => p.cuenta).length;
    const b = $('pvBadge'); b.textContent = actual ? actual.votos : 0; b.hidden = !(actual && e.fase === 'votando' && actual.votos);
    const kpi = (k, v, s) => `<div class="ad-panel ap-kpi"><span>${esc(k)}</span><strong>${esc(v)}</strong><small>${esc(s)}</small></div>`;
    $('pvCuerpo').innerHTML =
      `<section class="pv-kpis">
        ${kpi('Ya entraron', `${conNombre} de ${ps.length}`, conNombre === ps.length ? 'Están todos' : `Faltan ${ps.length - conNombre}`)}
        ${kpi('Sin elegir nombre', datos.sin_nombre.length, 'Entraron pero no han dicho quién son')}
        ${kpi('Categoría', actual ? `${actual.numero} de ${cats.length}` : '—', actual ? (e.fase === 'votando' ? 'Votando' : e.fase === 'fin' ? 'Votación terminada' : 'Cerrada') : 'Sin iniciar')}
        ${kpi('Votos en la actual', actual ? `${actual.votos} de ${ps.length}` : '—', actual ? `${Math.round(actual.votos / ps.length * 100)}%` : '')}
      </section>
      ${htmlMando(e, actual, cats)}
      ${htmlParticipantes(ps)}
      ${htmlCategorias(cats, e)}`;
  }

  function htmlMando(e, actual, cats){
    const sig = actual ? cats[actual.numero] : cats[0];
    let et, tit, txt, botones = '';
    if (e.fase === 'fin'){
      et = '<span class="pv-et">Votaciones terminadas</span>'; tit = 'Listo para presentar';
      txt = 'Todos ven la pantalla de fin. Abre "Presentar resultados" para revelar los ganadores.';
      botones = `<button type="button" class="pv-btn oro" data-pv-presentar>Presentar resultados</button><button type="button" class="pv-btn claro peq" data-pv-accion="espera">Volver a la sala de espera</button>`;
    } else if (!actual){
      et = '<span class="pv-et">Sin iniciar</span>'; tit = 'Sala de espera';
      txt = 'Todos están en la sala de espera. Cuando estén listos, inicia la primera categoría.';
      botones = `<button type="button" class="pv-btn" data-pv-abrir="${sig.id}">Iniciar categoría 1</button>`;
    } else if (e.fase === 'votando'){
      et = '<span class="pv-et vivo">Votando ahora</span>'; tit = `${actual.numero}. ${actual.titulo}`;
      txt = `Abierta hace ${duracion(datos.ahora_ms - (e.abierta_ms || datos.ahora_ms))}.${actual.solo ? ' ' + SOLO[actual.solo] + '.' : ''}`;
      botones = (sig ? `<button type="button" class="pv-btn oro" data-pv-saltar="${sig.id}">Pasar a la siguiente (${sig.numero})</button>`
                     : `<button type="button" class="pv-btn oro" data-pv-accion="fin">Terminar votaciones</button>`) +
        `<button type="button" class="pv-btn" data-pv-accion="cerrar">Cerrar votación</button>`;
    } else {
      et = '<span class="pv-et">Votación cerrada</span>'; tit = `${actual.numero}. ${actual.titulo}`;
      txt = sig ? `Siguiente: ${sig.numero}. ${sig.titulo}` : 'Era la última categoría. Termina las votaciones y presenta resultados.';
      botones = (sig ? `<button type="button" class="pv-btn" data-pv-abrir="${sig.id}">Iniciar categoría ${sig.numero}</button>`
                     : `<button type="button" class="pv-btn oro" data-pv-accion="fin">Terminar votaciones</button>`) +
        `<button type="button" class="pv-btn claro peq" data-pv-abrir="${actual.id}">Reabrir esta</button>`;
    }
    if (e.fase !== 'fin' && actual && sig) botones += `<button type="button" class="pv-btn claro peq" data-pv-accion="fin">Terminar votaciones</button>`;

    let detalle = '';
    if (actual){
      const pct = Math.round(actual.votos / datos.participantes.length * 100);
      const chips = datos.participantes.map(p => {
        const voto = actual.votantes.includes(p.id);
        return `<span class="pv-chip${voto ? ' si' : ''}${!p.cuenta ? ' fuera' : ''}" title="${voto ? 'Ya votó' : p.cuenta ? 'Falta' : 'No ha entrado'}">${avatar(p)}${esc(p.corto)}</span>`;
      }).join('');
      const max = Math.max(1, ...actual.ranking.map(r => r.votos));
      const conteo = verConteo ? `<div class="pv-conteo">${actual.ranking.length ? actual.ranking.map(r =>
        `<div class="pv-conteo-fila"><span>${esc(persona(r.id).corto)}</span><i style="width:${r.votos / max * 100}%"></i><b>${r.votos}</b></div>`).join('') : '<p>Todavía no hay votos.</p>'}</div>` : '';
      detalle = `<div class="pv-progreso"><div class="pv-barra"><span style="width:${pct}%"></span></div>
        <div class="pv-progreso-txt"><span>${actual.votos} de ${datos.participantes.length} votaron</span>
        <button type="button" class="pv-btn claro peq" data-pv-conteo>${verConteo ? 'Ocultar conteo' : 'Ver conteo parcial'}</button></div></div>
        <div class="pv-chips">${chips}</div>${conteo}`;
    }
    return `<section class="pv-mando" aria-live="polite"><div class="pv-mando-top"><div class="pv-mando-info">${et}<h2>${esc(tit)}</h2><p>${esc(txt)}</p></div>
      <div class="pv-acciones">${botones}</div></div>${detalle}</section>`;
  }

  function htmlParticipantes(ps){
    const filas = ps.map(p => {
      const est = p.cuenta ? ['entro', 'Entró'] : ['nunca', 'No ha entrado'];
      return `<tr><td><div class="pv-persona">${avatar(p)}<span class="ad-nombre">${esc(p.corto)}</span></div></td>
        <td><span class="pv-estado ${est[0]}">${est[1]}</span></td>
        <td>${p.cuenta ? `<span class="ad-nombre">${esc(p.cuenta.nombre)}</span><br><span class="ad-email">${esc(p.cuenta.email)}</span>` : '—'}</td>
        <td>${hora(p.primer_ms)}</td><td>${p.cuenta ? hace(p.ultimo_ms) : '—'}</td>
        <td class="num">${p.votos_emitidos}</td>
        <td>${p.cuenta ? `<button type="button" class="ad-btn ad-btn-sec ad-btn-sm" data-pv-liberar="${p.id}">Liberar nombre</button>` : ''}</td></tr>`;
    }).join('');
    const sin = datos.sin_nombre.length ? `<p class="pv-nota" style="margin-top:12px"><strong>Entraron pero aún no eligen quién son:</strong> ${datos.sin_nombre.map(x =>
      `${esc(x.nombre)} (${esc(x.email)})`).join(' · ')}</p>` : '';
    return `<section class="ad-panel ad-table-card"><div class="ad-table-head"><h2 class="ad-card-title">Quién ha entrado</h2>
      <span class="ad-count">${ps.filter(p => p.cuenta).length} de ${ps.length} eligieron su nombre</span></div>
      <div class="ad-table-wrap"><table class="ad-table pv-table"><thead><tr><th>Participante</th><th>Estado</th><th>Cuenta de POLARIS</th><th>Primer ingreso</th><th>Última actividad</th><th class="num">Votos</th><th></th></tr></thead>
      <tbody>${filas}</tbody></table></div>${sin}
      <p class="pv-nota" style="margin-top:8px">"Liberar nombre" sirve si alguien eligió el nombre equivocado: sus votos ya emitidos se mantienen con ese nombre.</p></section>`;
  }

  function htmlCategorias(cats, e){
    const est = { abierta:'Votando', cerrada:'Cerrada', pendiente:'Pendiente' };
    const filas = cats.map(c => `<tr class="${c.id === e.categoria ? 'actual' : ''}"><td class="num">${c.numero}</td>
      <td class="pv-tit-cat">${esc(c.titulo)}${c.solo ? `<br><span class="ad-email">${SOLO[c.solo]}</span>` : ''}</td>
      <td><span class="pv-estado ${c.estado}">${est[c.estado]}</span>${c.desempate ? ' <span class="ad-email">desempatada</span>' : ''}</td>
      <td class="num">${c.votos}</td>
      <td>${c.estado === 'abierta' ? '' : `<button type="button" class="ad-btn ad-btn-sec ad-btn-sm" data-pv-abrir="${c.id}">${c.estado === 'pendiente' ? 'Iniciar' : 'Reabrir'}</button>`}</td></tr>`).join('');
    return `<section class="ad-panel ad-table-card"><div class="ad-table-head"><h2 class="ad-card-title">Categorías</h2><span class="ad-count">${cats.filter(c => c.votos).length} de ${cats.length} con votos</span></div>
      <div class="ad-table-wrap"><table class="ad-table pv-table"><thead><tr><th class="num">#</th><th>Categoría</th><th>Estado</th><th class="num">Votos</th><th></th></tr></thead><tbody>${filas}</tbody></table></div></section>`;
  }

  /* ---------------- Acciones del panel ---------------- */
  function accion(ruta, cuerpo){
    if (ocupado) return;
    ocupado = true;
    api(ruta, cuerpo).then(cargar)
      .catch(err => alert((err && err.tipo === 'red') ? 'Sin conexión con el servidor. Revisa la red e intenta de nuevo.' : ((err && err.mensaje) || 'No se pudo. Intenta de nuevo.')))
      .finally(() => { ocupado = false; });
  }
  $('adPremios').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.pvConteo !== undefined){ verConteo = !verConteo; pintar(); return; }
    if (d.pvPresentar !== undefined || b.id === 'pvPresentar'){ abrirShow(); return; }
    if (b.id === 'pvConfig'){ abrirConfig(); return; }
    if (d.pvSaltar){   // cierra la actual y abre la siguiente de una, hayan votado todos o no
      const c = datos.categorias.find(x => x.id === Number(d.pvSaltar));
      const actual = datos.categorias.find(x => x.id === datos.estado.categoria);
      const faltan = actual ? datos.participantes.filter(p => p.cuenta).length - actual.votos : 0;
      if (faltan > 0 && !confirm(`Faltan ${faltan} por votar en "${actual.titulo}". Se cierra y arranca "${c.titulo}". ¿Seguir?`)) return;
      accion('/admin/premios-control', { accion:'abrir', categoria_id:c.id });
      return;
    }
    if (d.pvAbrir){
      const c = datos.categorias.find(x => x.id === Number(d.pvAbrir));
      const abierta = datos.estado.fase === 'votando' && datos.estado.categoria !== c.id;
      if (c.votos && !confirm(`"${c.titulo}" ya tiene ${c.votos} votos. Se reabre y se conservan; quien no votó podrá votar. ¿Seguir?`)) return;
      if (abierta && !confirm('Hay otra categoría votándose ahora mismo. Si sigues, esa se cierra. ¿Seguir?')) return;
      accion('/admin/premios-control', { accion:'abrir', categoria_id:c.id });
      return;
    }
    if (d.pvAccion){
      if (d.pvAccion === 'fin' && !confirm('¿Terminar las votaciones? Todos verán la pantalla de fin.')) return;
      accion('/admin/premios-control', { accion:d.pvAccion });
      return;
    }
    if (d.pvLiberar){
      const p = persona(Number(d.pvLiberar));
      if (!confirm(`¿Liberar el nombre de ${p.corto}? La cuenta ${p.cuenta.email} tendrá que volver a elegir quién es.`)) return;
      accion('/admin/premios-borrar', { que:'liberar', participante_id:p.id });
    }
  });

  /* ---------------- Configuración ---------------- */
  function abrirConfig(){
    cerrarConfig();
    document.body.insertAdjacentHTML('beforeend', `<div class="pv-modal-fondo" id="pvCfgFondo"></div>
      <div class="pv-modal" id="pvCfg" role="dialog" aria-modal="true" aria-labelledby="pvCfgTit">
        <h2 id="pvCfgTit">Configuración de las votaciones</h2>
        <p class="pv-nota">Para hacer pruebas y dejar todo listo antes del evento.</p>
        <div class="pv-opcion"><h3>Borrar votos</h3><p>Borra todos los votos y desempates y vuelve a la sala de espera. Se conservan quiénes entraron y el nombre que eligió cada uno.</p>
          <button type="button" class="ad-btn ad-btn-sec ad-btn-sm" data-cfg="votos">Borrar votos</button></div>
        <div class="pv-opcion pv-peligro"><h3>Reiniciar todo</h3><p>Borra votos, desempates, ingresos y los nombres elegidos. Queda como nuevo. Escribe <strong>REINICIAR</strong> para confirmar.</p>
          <input id="pvCfgTexto" autocomplete="off" placeholder="REINICIAR"><button type="button" class="ad-btn ad-btn-sm" data-cfg="todo">Reiniciar todo</button></div>
        <p class="pv-msg" id="pvCfgMsg" hidden></p>
        <div style="text-align:right;margin-top:14px"><button type="button" class="ad-btn ad-btn-sec ad-btn-sm" data-cfg="cerrar">Cerrar</button></div>
      </div>`);
    $('pvCfgFondo').addEventListener('click', cerrarConfig);
    $('pvCfg').addEventListener('click', e => {
      const b = e.target.closest('[data-cfg]'); if (!b) return;
      const que = b.dataset.cfg, msg = $('pvCfgMsg');
      if (que === 'cerrar'){ cerrarConfig(); return; }
      if (que === 'todo' && $('pvCfgTexto').value.trim().toUpperCase() !== 'REINICIAR'){ msg.textContent = 'Escribe REINICIAR para confirmar.'; msg.style.color = '#a3172b'; msg.hidden = false; return; }
      if (que === 'votos' && !confirm('¿Borrar todos los votos?')) return;
      b.disabled = true;
      api('/admin/premios-borrar', { que }).then(() => {
        msg.textContent = que === 'todo' ? 'Listo: todo quedó en ceros.' : 'Listo: votos borrados.'; msg.style.color = '#0f6543'; msg.hidden = false;
        return cargar();
      }, err => { msg.textContent = (err && err.mensaje) || 'No se pudo. Revisa la conexión.'; msg.style.color = '#a3172b'; msg.hidden = false; })
        .finally(() => { b.disabled = false; });
    });
  }
  function cerrarConfig(){ ['pvCfg', 'pvCfgFondo'].forEach(id => { const el = $(id); if (el) el.remove(); }); }

  /* =======================================================================
     Presentación
     ======================================================================= */
  document.body.insertAdjacentHTML('beforeend', `<div class="pv-show" id="pvShow" hidden role="dialog" aria-label="Presentación de resultados">
    <div class="pv-show-nieve" id="pvShowNieve" aria-hidden="true"></div>
    <div class="pv-luces" id="pvShowLuces" aria-hidden="true"></div>
    <div class="pv-escena" id="pvEscena"></div>
    <div class="pv-confeti" id="pvConfeti" aria-hidden="true"></div>
    <div class="pv-ctrl">
      <span class="pv-ctrl-n" id="pvCtrlN"></span>
      <button type="button" data-show="atras">Anterior</button>
      <button type="button" data-show="sonido" id="pvSonido">Sonido: sí</button>
      <button type="button" data-show="full">Pantalla completa</button>
      <button type="button" data-show="cerrar">Salir</button>
      <button type="button" class="prin" data-show="sig">Siguiente</button>
    </div></div>`);
  (function decorarShow(){
    const colores = ['#f2c14e', '#d7263d', '#39d98a', '#4fb3ff', '#ff8fd0'];
    $('pvShowLuces').innerHTML = Array.from({ length:30 }, (_, i) => `<i style="--c:${colores[i % 5]};--d:${(i % 5) * .3}s"></i>`).join('');
    $('pvShowNieve').innerHTML = Array.from({ length:50 }, () =>
      `<i style="left:${Math.random() * 100}%;--t:${2 + Math.random() * 5}px;--v:${8 + Math.random() * 10}s;--d:${-Math.random() * 18}s;--x:${-40 + Math.random() * 80}px"></i>`).join('');
  })();

  // idx: -1 portada, 0..n-1 categorías, n final. fase: intro | redoble | resultado | empate
  let show = { idx:-1, fase:'intro', timers:[] }, sonido = true, girando = false, giro = 0;
  const limpiarTimers = () => { show.timers.forEach(clearTimeout); show.timers = []; };
  const luego = (ms, fn) => show.timers.push(setTimeout(fn, ms));

  function abrirShow(){
    App.ejecutar(() => cargar().then(() => {
      show = { idx:-1, fase:'intro', timers:[] };
      $('pvShow').hidden = false;
      document.body.style.overflow = 'hidden';
      pantallaCompleta(true);
      escena();
    }));
  }
  function cerrarShow(){
    limpiarTimers(); detenerAudio();
    $('pvShow').hidden = true; document.body.style.overflow = '';
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    cargar().catch(() => {});
  }
  function pantallaCompleta(forzar){
    const el = $('pvShow');
    if (document.fullscreenElement){ if (!forzar) document.exitFullscreen().catch(() => {}); return; }
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  }

  // Podio: 1.º, 2.º y 3.º lugar como grupos (puede haber empates). Con desempate, el ganador va solo arriba.
  function podio(c){
    const grupos = [];
    c.ranking.forEach(r => {
      const g = grupos[grupos.length - 1];
      if (g && g.votos === r.votos) g.ids.push(r.id); else grupos.push({ votos:r.votos, ids:[r.id] });
    });
    if (grupos.length && grupos[0].ids.length > 1 && c.desempate && grupos[0].ids.includes(c.desempate.ganador_id)){
      const resto = grupos[0].ids.filter(id => id !== c.desempate.ganador_id);
      grupos.splice(0, 1, { votos:grupos[0].votos, ids:[c.desempate.ganador_id], desempate:c.desempate }, { votos:grupos[0].votos, ids:resto });
    }
    return grupos.slice(0, 3);
  }
  const empatado = c => { const g = podio(c); return g.length && g[0].ids.length > 1; };

  function escena(){
    limpiarTimers();
    const cats = datos.categorias, n = cats.length, el = $('pvEscena');
    $('pvCtrlN').textContent = show.idx < 0 ? 'Portada' : show.idx >= n ? 'Final' : `Categoría ${show.idx + 1} de ${n}`;
    $('pvConfeti').innerHTML = '';
    if (show.idx < 0){
      el.innerHTML = `<div class="pv-entra"><span class="pv-sticker rojo">Edición Navidad 2026</span>
        <h1 class="pv-meme" style="font-size:clamp(60px,11vw,190px)">Premios<br>del Parche</h1>
        <span class="pv-sticker">Desarrollo de Operaciones</span>
        <p class="pv-pista">${n} categorías · pulsa Siguiente o la flecha derecha para empezar</p></div>`;
      return;
    }
    if (show.idx >= n){ pintarFinal(); return; }
    const c = cats[show.idx];
    if (show.fase === 'intro'){
      el.innerHTML = `<div class="pv-entra"><span class="pv-sticker">Categoría ${c.numero} de ${n}</span>
        <h1 class="pv-meme" style="font-size:clamp(40px,6.4vw,110px)">${esc(c.titulo)}</h1>
        <p class="pv-desc">${esc(c.desc)}</p>
        <p class="pv-pista">${c.votos} votos · pulsa Siguiente para los redoblantes</p></div>`;
      return;
    }
    if (show.fase === 'redoble'){
      el.innerHTML = `<svg class="pv-tambor" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <ellipse cx="12" cy="9" rx="8" ry="3"/><path d="M4 9v7c0 1.66 3.58 3 8 3s8-1.34 8-3V9"/><path d="M4 12l4 6M20 12l-4 6M9 12l3 7M15 12l-3 7"/><path d="M3 3l6 5M21 3l-6 5"/></svg>
        <h1 class="pv-meme pv-suspenso" style="font-size:clamp(44px,7vw,120px)">Y el premio<br>es para…</h1>
        <p class="pv-pista">${esc(c.titulo)}</p>`;
      redoble(3.2);
      luego(3400, () => { show.fase = empatado(c) && !c.desempate ? 'empate' : 'resultado'; escena(); });
      return;
    }
    if (show.fase === 'empate'){ pintarEmpate(c); return; }
    pintarResultado(c);
  }

  function pintarResultado(c){
    const el = $('pvEscena'), g = podio(c);
    if (!g.length){
      el.innerHTML = `<span class="pv-sticker rojo">${esc(c.titulo)}</span><h1 class="pv-meme" style="font-size:clamp(44px,7vw,120px)">Nadie votó</h1><p class="pv-vacio">Qué oso. Esta categoría queda desierta.</p>`;
      return;
    }
    const lugar = (grupo, pos) => {
      if (!grupo) return `<div class="pv-puesto pv-p${pos}"></div>`;
      const gente = grupo.ids.map(id => { const p = persona(id); return `<div class="pv-puesto-persona">${pos === 1 ? corona() : ''}${avatar(p)}<span class="pv-puesto-nombre">${esc(p.corto)}</span></div>`; }).join('');
      const votos = `${grupo.votos} ${grupo.votos === 1 ? 'voto' : 'votos'}${grupo.desempate ? ' · ganó el desempate' : ''}`;
      return `<div class="pv-puesto pv-p${pos}" data-pos="${pos}"><div class="pv-puesto-gente">${gente}</div><span class="pv-puesto-votos">${votos}</span><div class="pv-bloque">${pos}</div></div>`;
    };
    el.innerHTML = `<span class="pv-sticker">Categoría ${c.numero}</span>
      <h1 class="pv-meme" style="font-size:clamp(30px,4.2vw,72px)">${esc(c.titulo)}</h1>
      <div class="pv-podio">${lugar(g[1], 2)}${lugar(g[0], 1)}${lugar(g[2], 3)}</div>`;
    const ver = pos => { const x = el.querySelector(`[data-pos="${pos}"]`); if (x) x.classList.add('ver'); };
    luego(200, () => { ver(3); golpe(0, .5, .25, 900); });
    luego(1300, () => { ver(2); golpe(0, .5, .25, 900); });
    luego(2600, () => { ver(1); platillo(); bombo(); confeti(); });
  }
  const corona = () => `<svg class="pv-corona" viewBox="0 0 24 24" fill="currentColor" stroke="#000" stroke-width="1.2" stroke-linejoin="round" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/></svg>`;

  function pintarEmpate(c){
    const g = podio(c), ids = g[0].ids, el = $('pvEscena');
    el.innerHTML = `<span class="pv-sticker rojo">Categoría ${c.numero} · ${g[0].votos} ${g[0].votos === 1 ? 'voto' : 'votos'} cada uno</span>
      <h1 class="pv-meme pv-entra" style="font-size:clamp(44px,6.5vw,110px)">¡Empate!</h1>
      <div class="pv-ruleta-zona">
        <div class="pv-ruleta"><div class="pv-ruleta-flecha"></div>${rueda()}</div>
        <div class="pv-ruleta-lado">
          <div class="pv-empate-gente" style="margin:0">${ids.map(id => { const p = persona(id); return `<div class="pv-puesto-persona">${avatar(p)}<span class="pv-puesto-nombre">${esc(p.corto)}</span></div>`; }).join('')}</div>
          <p class="pv-pista" style="margin:0">Esto se define en la arena. Giren la ruleta de retos.</p>
          <div class="pv-reto" id="pvReto"></div>
          <button type="button" class="pv-btn oro" data-show="girar">Girar la ruleta</button>
          <div class="pv-ganadores-btn" id="pvGanadores" hidden>${ids.map(id => `<button type="button" class="pv-btn" data-ganador="${id}">Ganó ${esc(persona(id).corto)}</button>`).join('')}</div>
        </div>
      </div>`;
    giro = 0;
  }
  function rueda(){
    const n = RETOS.length, a = 360 / n, r = 100, colores = ['#d7263d', '#124536', '#f2c14e', '#fff6e5'];
    const pt = (ang, rad) => [r + rad * Math.sin(ang * Math.PI / 180), r - rad * Math.cos(ang * Math.PI / 180)];
    const sectores = RETOS.map((t, i) => {
      const [x1, y1] = pt(i * a, r), [x2, y2] = pt((i + 1) * a, r), mid = i * a + a / 2, col = colores[i % 4];
      const claro = col === '#f2c14e' || col === '#fff6e5';
      const palabras = t.split(' ').reduce((l, w) => { const u = l.length - 1; if (u >= 0 && (l[u] + ' ' + w).length <= 13) l[u] += ' ' + w; else l.push(w); return l; }, []);
      return `<path d="M${r},${r} L${x1},${y1} A${r},${r} 0 0 1 ${x2},${y2} Z" fill="${col}" stroke="#000" stroke-width="1.5"/>
        <g transform="rotate(${mid} ${r} ${r})"><text x="${r}" y="${r - 58}" text-anchor="middle" font-family="Anton, Impact, sans-serif" font-size="8.2" fill="${claro ? '#14110f' : '#fff'}" transform="rotate(-90 ${r} ${r - 58}) translate(0 3)">${palabras.map((w, k) => `<tspan x="${r}" dy="${k ? 9 : -(palabras.length - 1) * 4.5}">${esc(w)}</tspan>`).join('')}</text></g>`;
    }).join('');
    return `<svg class="rueda" id="pvRueda" viewBox="-4 -4 208 208">${sectores}<circle cx="${r}" cy="${r}" r="14" fill="#14110f" stroke="#f2c14e" stroke-width="3"/></svg>`;
  }
  function girar(){
    if (girando) return;
    girando = true;
    const n = RETOS.length, a = 360 / n, elegido = Math.floor(Math.random() * n);
    const dentro = a * (.2 + Math.random() * .6);
    const base = Math.ceil(giro / 360) * 360 + 360 * 6;
    giro = base + (360 - (elegido * a + dentro));
    $('pvRueda').style.transform = `rotate(${giro}deg)`;
    $('pvReto').textContent = '';
    tictac(5.2);
    luego(5600, () => {
      girando = false;
      $('pvReto').textContent = RETOS[elegido];
      platillo();
      $('pvGanadores').hidden = false;
      show.reto = RETOS[elegido];
    });
  }
  function elegirGanador(id){
    const c = datos.categorias[show.idx];
    api('/admin/premios-desempate', { categoria_id:c.id, ganador_id:id, reto:show.reto || '' }).then(() => cargar()).then(() => {
      show.fase = 'resultado'; escena();
    }, () => alert('No se pudo guardar el desempate. Revisa la conexión e intenta de nuevo.'));
  }

  function pintarFinal(){
    const items = datos.categorias.map(c => {
      const g = podio(c);
      const gente = g.length ? g[0].ids.map(persona) : [];
      return `<div class="pv-final-item">${gente.length ? avatar(gente[0]) : ''}<div><small>${esc(c.titulo)}</small><strong>${gente.length ? gente.map(p => esc(p.corto)).join(' y ') : 'Desierta'}</strong></div></div>`;
    }).join('');
    $('pvEscena').innerHTML = `<h1 class="pv-meme pv-entra" style="font-size:clamp(40px,6vw,96px)">¡Felices fiestas, parche!</h1>
      <span class="pv-sticker">Los ganadores de 2026</span><div class="pv-final">${items}</div>`;
    confeti(); platillo();
  }

  function avanzar(){
    if (girando) return;
    const n = datos.categorias.length;
    if (show.idx < 0){ show = { idx:0, fase:'intro', timers:[] }; escena(); return; }
    if (show.idx >= n) return;
    if (show.fase === 'intro'){ show.fase = 'redoble'; escena(); return; }
    if (show.fase === 'redoble' || show.fase === 'empate') return;
    show = { idx:show.idx + 1, fase:'intro', timers:show.timers }; escena();
  }
  function retroceder(){
    if (girando) return;
    detenerAudio();
    if (show.idx < 0) return;
    if (show.fase !== 'intro' && show.idx < datos.categorias.length){ show.fase = 'intro'; escena(); return; }
    show = { idx:show.idx - 1, fase:'intro', timers:show.timers }; escena();
  }
  $('pvShow').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const a = b.dataset.show;
    if (a === 'sig') avanzar();
    else if (a === 'atras') retroceder();
    else if (a === 'cerrar') cerrarShow();
    else if (a === 'full') pantallaCompleta();
    else if (a === 'girar') girar();
    else if (a === 'sonido'){ sonido = !sonido; b.textContent = `Sonido: ${sonido ? 'sí' : 'no'}`; if (!sonido) detenerAudio(); }
    else if (b.dataset.ganador) elegirGanador(Number(b.dataset.ganador));
  });
  document.addEventListener('keydown', e => {
    if ($('pvShow').hidden) return;
    if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown'){ e.preventDefault(); avanzar(); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp'){ e.preventDefault(); retroceder(); }
    else if (e.key === 'Escape' && !document.fullscreenElement) cerrarShow();
    else if (e.key === 'f' || e.key === 'F') pantallaCompleta();
  });

  /* ---------------- Confeti ---------------- */
  function confeti(){
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const colores = ['#f2c14e', '#d7263d', '#39d98a', '#fff6e5', '#4fb3ff', '#ff8fd0'];
    $('pvConfeti').innerHTML = Array.from({ length:160 }, () =>
      `<i style="left:${Math.random() * 100}%;--w:${6 + Math.random() * 8}px;--c:${colores[Math.floor(Math.random() * 6)]};--v:${2.6 + Math.random() * 2.6}s;--d:${Math.random() * .8}s;--r:${Math.random() * 360}deg;--x:${-120 + Math.random() * 240}px"></i>`).join('');
  }

  /* ---------------- Sonido (sintetizado, sin archivos) ---------------- */
  let ctx = null, ruido = null, nodos = [];
  function audio(){
    if (!sonido) return null;
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return null;
    if (!ctx){
      ctx = new A();
      ruido = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = ruido.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function golpe(cuando, vol, dur, freq, tipo){
    const c = audio(); if (!c) return;
    const t = c.currentTime + cuando;
    const s = c.createBufferSource(); s.buffer = ruido;
    const f = c.createBiquadFilter(); f.type = tipo || 'bandpass'; f.frequency.value = freq || 1800;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(c.destination);
    s.start(t, Math.random() * 1.5); s.stop(t + dur);
    nodos.push(s);
  }
  function redoble(seg){
    if (!audio()) return;
    let t = 0;
    while (t < seg){ const p = t / seg; golpe(t, .18 + .45 * p, .07, 1700 + 600 * p); t += .075 - .04 * p; }
    luego(seg * 1000, () => { platillo(); bombo(); });
  }
  function platillo(){ golpe(0, .55, 1.9, 6000, 'highpass'); }
  function bombo(){
    const c = audio(); if (!c) return;
    const t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + .45);
    g.gain.setValueAtTime(.9, t); g.gain.exponentialRampToValueAtTime(.001, t + .5);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + .5);
    nodos.push(o);
  }
  function tictac(seg){
    if (!audio()) return;
    let t = 0, paso = .05;
    while (t < seg){ golpe(t, .25, .03, 3500); paso *= 1.075; t += paso; }
  }
  function detenerAudio(){ nodos.forEach(n => { try { n.stop(); } catch (e) {} }); nodos = []; }
})();
