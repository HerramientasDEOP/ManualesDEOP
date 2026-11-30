/* Shark Tank · La Conquista del Coliseo. Todo corre en el navegador: no guarda ni envía datos. */

// ======== Datos fáciles de cambiar ========
// ID del video de YouTube con un ejemplo de pitch (lo que va después de "v=" en el enlace).
const SHARK_TANK_VIDEO_ID = "ELHNkj8mAEE";
// Fecha límite para cargar el video (hora de Colombia, UTC−5).
const FECHA_LIMITE = Date.parse('2026-12-04T23:59:00-05:00');
// Fin del Shark Tank (después de esto todas las etapas del roadmap quedan como hechas).
const FIN_EVENTO = Date.parse('2026-12-18T23:59:59-05:00');

(function(){
  'use strict';
  const $ = (id) => document.getElementById(id);
  const reducido = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Contador regresivo ---------- */
  const cuenta = $('stCuenta');
  const dos = (n) => String(n).padStart(2, '0');
  function tic(){
    const falta = FECHA_LIMITE - Date.now();
    if (falta <= 0){
      cuenta.classList.add('fin');
      $('stCuentaEt').textContent = '¡Se cerró la entrega de videos!';
      return false;
    }
    const s = Math.floor(falta / 1000);
    const v = { d: Math.floor(s / 86400), h: Math.floor(s / 3600) % 24, m: Math.floor(s / 60) % 60, s: s % 60 };
    cuenta.querySelectorAll('[data-u]').forEach((el) => { el.textContent = dos(v[el.dataset.u]); });
    return true;
  }
  if (tic()){ const t = setInterval(() => { if (!tic()) clearInterval(t); }, 1000); }

  /* ---------- Menú de anclas: resalta la sección visible ---------- */
  const enlaces = Array.from(document.querySelectorAll('.st-nav a'));
  if ('IntersectionObserver' in window){
    const io = new IntersectionObserver((ents) => {
      ents.forEach((e) => {
        if (!e.isIntersecting) return;
        enlaces.forEach((a) => {
          const on = a.getAttribute('href') === '#' + e.target.id;
          a.classList.toggle('on', on);
          if (on && a.scrollIntoView) a.parentElement.scrollTo({ left: a.offsetLeft - 20, behavior: reducido ? 'auto' : 'smooth' });
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    document.querySelectorAll('.st-sec').forEach((s) => io.observe(s));
  }

  /* ---------- Roadmap: etapa actual + expandir ---------- */
  const hitos = Array.from(document.querySelectorAll('#stRoad li'));
  const ahora = Date.now();
  let actual = -1;
  hitos.forEach((li, i) => { if (ahora >= Date.parse(li.dataset.desde)) actual = i; });
  if (ahora > FIN_EVENTO) actual = hitos.length;   // todo terminó
  if (actual < 0) actual = 0;                        // antes del lanzamiento: resalta el punto de partida
  hitos.forEach((li, i) => {
    li.classList.toggle('hecho', i < actual);
    li.classList.toggle('actual', i === actual);
    const b = li.querySelector('.st-hito');
    const abrir = (si) => { li.classList.toggle('abierto', si); b.setAttribute('aria-expanded', String(si)); };
    abrir(i === actual);
    b.addEventListener('click', () => abrir(!li.classList.contains('abierto')));
  });

  /* ---------- Barra de tiempo del video ---------- */
  const BLOQUES = [
    { de: 0, a: 15, tit: 'Preséntate', txt: 'Quién eres y qué operación o planta lideras.',
      ej: '“Hola, soy Ana Martínez, Champion de la planta de concreto Norte; lidero un equipo de 25 agentes de servicio.”' },
    { de: 15, a: 45, tit: 'La situación actual (línea base)', txt: '¿Qué problema u oportunidad encontraste? Cuéntalo con datos.',
      ej: '“En octubre nuestras jornadas promediaron 9,6 horas y pagamos 180 horas extra que no estaban planeadas.”' },
    { de: 45, a: 80, tit: 'Tu objetivo SMART y la herramienta', txt: 'Plantea tu objetivo SMART y la herramienta que usarás: Locomboo, Orion, Eureka, Head Count…',
      ej: '“Mi objetivo: reducir en un 2% la duración promedio de las jornadas en diciembre frente a octubre, usando Locomboo y la malla de turnos.”' },
    { de: 80, a: 110, tit: 'El impacto esperado', txt: 'Tiempos, horas, costos, contención de gastos, escalabilidad.',
      ej: '“Son cerca de 90 horas menos al mes, menos costo en horas extra y un equipo que llega más temprano a casa. Y se puede replicar en otras plantas.”' },
    { de: 110, a: 120, tit: 'Cierre', txt: 'Responde la gran pregunta: ¿por qué deberían invertir en mi compromiso?',
      ej: '“Inviertan en mi compromiso: es medible, ya tengo la línea base y el equipo listo para arrancar.”' },
  ];
  const mmss = (s) => Math.floor(s / 60) + ':' + dos(s % 60);
  const barra = $('stBarra'), det = $('stBarraDet');
  BLOQUES.forEach((b, i) => {
    const bt = document.createElement('button');
    bt.type = 'button'; bt.setAttribute('role', 'tab'); bt.id = 'stB' + i;
    bt.style.flex = String(b.a - b.de);
    bt.setAttribute('aria-label', `${mmss(b.de)} a ${mmss(b.a)}: ${b.tit}`);
    bt.innerHTML = `${i + 1}<small>${mmss(b.de)}</small>`;
    bt.addEventListener('click', () => elegirBloque(i));
    barra.appendChild(bt);
  });
  function elegirBloque(i){
    const b = BLOQUES[i];
    barra.querySelectorAll('button').forEach((x, n) => x.setAttribute('aria-selected', String(n === i)));
    det.setAttribute('aria-labelledby', 'stB' + i);
    det.innerHTML = `<span class="t">${mmss(b.de)} – ${mmss(b.a)} · ${b.a - b.de} s</span><h4>${b.tit}</h4><p>${b.txt}</p><blockquote>${b.ej}</blockquote>`;
  }
  elegirBloque(0);

  /* ---------- Tarjetas SMART que se voltean ---------- */
  document.querySelectorAll('.st-flip').forEach((f) => {
    f.addEventListener('click', () => f.setAttribute('aria-pressed', String(f.getAttribute('aria-pressed') !== 'true')));
  });

  /* ---------- Ejemplo: resaltar cada letra ---------- */
  const ejemplo = $('stEjemplo');
  const letras = Array.from(document.querySelectorAll('#stLetras button'));
  let fija = null;
  function resaltar(l){
    ejemplo.classList.toggle('activo', !!l);
    ejemplo.querySelectorAll('span[data-l]').forEach((s) => s.classList.toggle('on', s.dataset.l === l));
    letras.forEach((b) => b.classList.toggle('on', b.dataset.l === l));
  }
  letras.forEach((b) => {
    b.addEventListener('mouseenter', () => resaltar(b.dataset.l));
    b.addEventListener('mouseleave', () => resaltar(fija));
    b.addEventListener('focus', () => resaltar(b.dataset.l));
    b.addEventListener('blur', () => resaltar(fija));
    b.addEventListener('click', () => { fija = fija === b.dataset.l ? null : b.dataset.l; resaltar(fija || null); });
  });

  /* ---------- Arma tu objetivo SMART ---------- */
  const form = $('stForm'), salida = $('stResultado');
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const limpio = (v) => v.trim().replace(/\s+/g, ' ').replace(/[.,;]+$/, '');
  const AYUDA = { s: '[qué quieres lograr]', m: '[cuánto]', t: '[para cuándo]', a: '[cómo y con qué herramienta]', r: '[para qué]' };
  function partes(){
    const v = {};
    ['s', 'm', 't', 'a', 'r'].forEach((k) => { v[k] = limpio(form.elements[k].value); });
    return v;
  }
  // Agrega "a través de" / "con el propósito de" solo si la persona no empezó ya con un conector.
  const YA_CONECTA = { a: /^(a trav[eé]s|mediante|usando|utilizando|con |por medio|gracias a|implementando|aplicando)/i,
                       r: /^(con el prop[oó]sito|para |con el fin|con el objetivo|a fin de|buscando|logrando)/i };
  function conectar(k, txt, palabra){
    const t = txt.charAt(0).toLowerCase() + txt.slice(1);
    return YA_CONECTA[k].test(txt) ? t : palabra + ' ' + t;
  }
  function frase(v, html){
    const p = (k, txt) => v[k] ? (html ? esc(txt) : txt) : (html ? `<span class="vacio">${AYUDA[k]}</span>` : AYUDA[k]);
    const s = v.s ? v.s.charAt(0).toUpperCase() + v.s.slice(1) : '';
    return `${p('s', s)} ${p('m', v.m)} ${p('t', v.t)}, ${p('a', v.a ? conectar('a', v.a, 'a través de') : '')}, ${p('r', v.r ? conectar('r', v.r, 'con el propósito de') : '')}.`;
  }
  function pintar(){ salida.innerHTML = frase(partes(), true); }
  form.addEventListener('input', pintar);
  form.addEventListener('submit', (e) => e.preventDefault());
  pintar();
  const aviso = $('stCopiado');
  let avisoT;
  function avisar(t){ aviso.textContent = t; clearTimeout(avisoT); avisoT = setTimeout(() => { aviso.textContent = ''; }, 2600); }
  $('stCopiar').addEventListener('click', async () => {
    const v = partes();
    if (!v.s && !v.m && !v.t && !v.a && !v.r){ avisar('Primero llena los campos.'); return; }
    const texto = frase(v, false);
    try {
      await navigator.clipboard.writeText(texto);
      avisar('¡Copiado!');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = texto; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
      avisar(ok ? '¡Copiado!' : 'No se pudo copiar: selecciona el texto y cópialo.');
    }
  });
  $('stLimpiar').addEventListener('click', () => { form.reset(); pintar(); form.elements.s.focus(); });

  /* ---------- Video de ejemplo ---------- */
  const caja = $('stVideo');
  if (SHARK_TANK_VIDEO_ID && SHARK_TANK_VIDEO_ID !== 'PENDIENTE'){
    caja.innerHTML = `<div class="st-video-marco"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(SHARK_TANK_VIDEO_ID)}?rel=0" title="Ejemplo de pitch en Shark Tank" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`;
  } else {
    caja.innerHTML = '<div class="st-video-pend"><svg class="st-i" aria-hidden="true"><use href="#i-video"/></svg><strong>Muy pronto: un ejemplo de pitch de Shark Tank</strong><p>Aquí verás cómo un emprendedor vende su idea en pocos minutos.</p></div>';
  }

  /* ---------- Temporizadores para practicar ---------- */
  document.querySelectorAll('.st-reloj').forEach((r) => {
    const total = Number(r.dataset.seg), v = r.querySelector('.st-reloj-v'), b = r.querySelector('[data-reloj]');
    let fin = 0, t = null;
    const mostrar = (s) => { v.textContent = mmss(Math.max(0, s)); };
    function parar(texto){ clearInterval(t); t = null; r.classList.remove('corre'); b.textContent = texto; }
    b.addEventListener('click', () => {
      if (t){ parar('Reiniciar'); return; }
      if (b.textContent === 'Reiniciar'){ r.classList.remove('fin'); mostrar(total); b.textContent = 'Practicar'; return; }
      r.classList.remove('fin'); r.classList.add('corre'); b.textContent = 'Detener';
      fin = Date.now() + total * 1000;
      t = setInterval(() => {
        const s = Math.ceil((fin - Date.now()) / 1000);
        mostrar(s);
        if (s <= 0){ parar('Reiniciar'); r.classList.add('fin'); }
      }, 250);
    });
  });

  /* ---------- Pestañas del formato ---------- */
  const tabs = Array.from(document.querySelectorAll('#stTabs [role="tab"]'));
  function tab(i, foco){
    tabs.forEach((t, n) => {
      t.setAttribute('aria-selected', String(n === i)); t.tabIndex = n === i ? 0 : -1;
      $(t.getAttribute('aria-controls')).hidden = n !== i;
    });
    if (foco) tabs[i].focus();
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => tab(i));
    t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') tab((i + 1) % tabs.length, true);
      if (e.key === 'ArrowLeft') tab((i - 1 + tabs.length) % tabs.length, true);
    });
  });
  tab(0);

  /* ---------- Checklist ---------- */
  const checks = Array.from(document.querySelectorAll('#stCheck input'));
  let celebrado = false;
  function revisar(){
    const n = checks.filter((c) => c.checked).length;
    $('stProgTxt').textContent = `${n} de ${checks.length}`;
    $('stProg').style.width = (n * 100 / checks.length) + '%';
    const todo = n === checks.length;
    $('stListo').hidden = !todo;
    if (todo && !celebrado){ celebrado = true; confeti(90); }
    if (!todo) celebrado = false;
  }
  checks.forEach((c) => c.addEventListener('change', revisar));
  revisar();

  function confeti(n){
    if (reducido) return;
    const caja = $('stConfeti'), colores = ['#E30613', '#0B2A5B', '#C9A227', '#f0d77a', '#ffffff'];
    for (let i = 0; i < n; i++){
      const p = document.createElement('i');
      p.style.left = Math.random() * 100 + 'vw';
      p.style.background = colores[i % colores.length];
      p.style.animationDuration = (2.2 + Math.random() * 2) + 's';
      p.style.animationDelay = (Math.random() * .6) + 's';
      caja.appendChild(p);
      setTimeout(() => p.remove(), 5200);
    }
  }
})();
