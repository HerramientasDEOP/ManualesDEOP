/* =========================================================================
   Premios del Parche · votación en vivo de fin de año (evento interno).
   - Entrada: contraseña del evento (se guarda en localStorage) + cuenta de POLARIS.
   - El admin abre y cierra cada categoría; esta página consulta el estado cada 6 s
     y muestra lo que toca: elegir quién eres, sala de espera, votar, voto registrado o fin.
   - El voto es definitivo: se elige y luego se confirma.
   ========================================================================= */
(function () {
  'use strict';
  const P = window.Plataforma;
  const $ = id => document.getElementById(id);
  const KEY_CLAVE = 'pfPremiosClave', KEY_ULTIMO = 'pfUltimoCorreo';
  const HASH_CLAVE = 'ac010b3eee82c0e57c379d36218d04a7bdcb0731d77ce157695b8d891d245fa2';
  const CADA_MS = 6000, CADA_OCULTO_MS = 20000;   // consultas livianas: solo leen
  const FOTOS = '../Recursos/Premios/';

  const FRASES = [
    'Cuando el host dice "ya casi empezamos"… y no empezamos.',
    'Tranquilos: esto no afecta la evaluación de desempeño. Creo.',
    'Votar es secreto. Que se sepa igual en Radio Pasillo: también.',
    'Si te ganas uno, no es bullying: es reconocimiento.',
    'Las amistades se ponen a prueba en 3, 2, 1…',
    'Lo que pasa en los premios se queda en los premios (y en el grupo de WhatsApp).',
    'Nadie: … El equipo en diciembre: "hagamos premios".',
    'Ve preparando el discurso de aceptación. Por si acaso.',
    'Recuerda: aquí nadie es impuntual, solo "llega en su propio horario".',
    'Los votos no se compran… pero un buñuelo ayuda.',
    'Recordatorio de Recursos Humanos: los premios no se pueden apelar.',
    'Esta reunión pudo haber sido un correo. Pero no: es una ceremonia.',
    'Por favor no robar la grapadora del compañero durante la premiación.',
    'Se solicita a los nominados mantener la compostura. O no.'
  ];
  const VOTADO = [
    'No hay devolución, como el aguinaldo.',
    'Ya puedes poner cara de "yo no fui".',
    'Tu secreto está a salvo con nosotros.',
    'Ese voto ya está en la urna, mi rey.'
  ];

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const store = {
    get(k){ try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v){ try { localStorage.setItem(k, v); } catch (e) {} },
    del(k){ try { localStorage.removeItem(k); } catch (e) {} }
  };
  const azar = l => l[Math.floor(Math.random() * l.length)];

  /* ---------------- Avatares: foto si existe, si no las iniciales ---------------- */
  const iniciales = n => { const w = String(n || '').split(/\s+/).filter(Boolean); return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '').slice(0, 2)).toUpperCase(); };
  function avatar(p, tam){
    return `<span class="pr-ava" style="--h:${(p.id * 47) % 360};${tam ? `--s:${tam}px` : ''}"><b>${esc(iniciales(p.corto))}</b>` +
      `<img src="${FOTOS}${esc(p.foto)}" alt="" loading="lazy" onerror="this.remove()"></span>`;
  }

  /* ---------------- Decoración ---------------- */
  (function decorar(){
    const colores = ['#f2c14e', '#d7263d', '#39d98a', '#4fb3ff', '#ff8fd0'];
    $('prLuces').innerHTML = Array.from({ length:22 }, (_, i) => `<i style="--c:${colores[i % 5]};--d:${(i % 5) * .3}s"></i>`).join('');
  })();

  /* ---------------- Memes: Recursos/Premios/memes/meme1.png, meme2.png… (o .jpg) ----------------
     Se buscan en orden hasta que falte uno; así basta con subir el archivo con el número siguiente.
     Son archivos estáticos de GitHub Pages: no tocan el servidor de Cloudflare. */
  const MEMES = FOTOS + 'memes/meme';
  let memes = null, memesListos = null, idxMeme = 0;
  function probar(url){
    return new Promise(ok => { const i = new Image(); i.onload = () => ok(url); i.onerror = () => ok(null); i.src = url; });
  }
  function cargarMemes(){
    if (memesListos) return memesListos;
    memes = [];
    const sig = n => n > 60 ? Promise.resolve() :
      probar(`${MEMES}${n}.png`).then(u => u || probar(`${MEMES}${n}.jpg`)).then(u => u || probar(`${MEMES}${n}.jpeg`))
        .then(u => { if (!u) return; memes.push(u); return sig(n + 1); });
    memesListos = sig(1).then(() => {   // orden al azar para que cada quien vea uno distinto
      for (let i = memes.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [memes[i], memes[j]] = [memes[j], memes[i]]; }
      return memes;
    });
    return memesListos;
  }
  function ponerMeme(caja, img, siguiente){
    cargarMemes().then(l => {
      if (!l.length){ $(caja).hidden = true; return; }
      const url = siguiente ? l[idxMeme++ % l.length] : azar(l);
      if ($(img).getAttribute('src') !== url) $(img).src = url;
      $(caja).hidden = false;
    });
  }

  /* ---------------- Vistas ---------------- */
  const VISTAS = ['vCargando', 'vClave', 'vAcceso', 'vQuien', 'vSala', 'vVotar', 'vEstado'];
  let vistaActual = 'vCargando';
  function mostrar(id){
    if (vistaActual === id) return;
    vistaActual = id;
    VISTAS.forEach(v => { $(v).hidden = v !== id; });
    window.scrollTo(0, 0);
  }
  function cargando(t){ $('vCargando').querySelector('p').textContent = t || 'Calentando la tarima…'; mostrar('vCargando'); }

  /* ---------------- Ventana ---------------- */
  let alCerrarModal = null;
  function abrirModal(titulo, html){
    $('prModalTit').textContent = titulo;
    $('prModalCuerpo').innerHTML = html;
    $('prModal').hidden = false; $('prModalFondo').hidden = false;
    const b = $('prModal').querySelector('button'); if (b) b.focus();
  }
  function cerrarModal(){ $('prModal').hidden = true; $('prModalFondo').hidden = true; alCerrarModal = null; }
  $('prModalFondo').addEventListener('click', cerrarModal);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('prModal').hidden) cerrarModal(); });
  $('prModal').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-cerrar')) cerrarModal();
    if (b.hasAttribute('data-activar')) P.activarConexion();
    if (b.hasAttribute('data-ok') && alCerrarModal) alCerrarModal();
  });

  let toastTimer = null;
  function toast(t){
    let el = document.querySelector('.pr-toast');
    if (!t){ if (el) el.remove(); return; }
    if (!el){ el = document.createElement('div'); el.className = 'pr-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = t;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toast(''), 4000);
  }

  /* ---------------- API ---------------- */
  let clave = store.get(KEY_CLAVE);
  const api = (ruta, cuerpo) => P.llamar(ruta, Object.assign({ token:P.getToken(), clave }, cuerpo || {}));
  // Errores comunes de cualquier llamada. Devuelve true si ya lo manejó.
  function errorComun(err){
    if (err && err.tipo === 'red') return false;
    if (err && err.status === 401){ detener(); P.salir(); mostrarAcceso('Tu sesión terminó. Ingresa de nuevo.'); return true; }
    if (err && err.error === 'clave_premios'){ detener(); store.del(KEY_CLAVE); clave = null; mostrarClave('La contraseña del evento no es correcta.'); return true; }
    if (err && (err.error === 'ruta_no_existe' || err.error === 'error_servidor')){
      detener(); cargando('Los premios se están preparando. Vuelve en unos minutos.');
      $('vCargando').querySelector('.pr-spin').hidden = true; return true;
    }
    return false;
  }
  function modalRed(reintento){
    alCerrarModal = () => { cerrarModal(); reintento(); };
    abrirModal('Sin conexión', `<p>No pudimos conectar con el servidor. Desde la red de CEMEX, pulsa <strong>Activar conexión</strong>, dale <strong>Continuar</strong> en la advertencia y vuelve aquí.</p>
      <div class="pr-fila"><button type="button" class="pr-btn sec" data-activar>Activar conexión</button><button type="button" class="pr-btn" data-ok>Reintentar</button></div>`);
  }

  /* ---------------- Contraseña del evento ---------------- */
  function mostrarClave(msg){
    $('prUser').hidden = true;
    const m = $('prClaveMsg'); m.textContent = msg || ''; m.hidden = !msg;
    mostrar('vClave'); setTimeout(() => $('prClave').focus(), 50);
  }
  function hash(t){
    if (!window.crypto || !crypto.subtle || !window.TextEncoder) return Promise.resolve(null);
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))
      .then(b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''), () => null);
  }
  $('prFormClave').addEventListener('submit', e => {
    e.preventDefault();
    const v = $('prClave').value.trim();
    if (!v){ mostrarClave('Escribe la contraseña.'); return; }
    hash(v).then(h => {
      if (h && h !== HASH_CLAVE){ mostrarClave('Esa no es. Pregúntale al organizador.'); return; }
      clave = v; store.set(KEY_CLAVE, v); $('prClave').value = '';
      iniciar();
    });
  });

  /* ---------------- Ingreso con correo ---------------- */
  function mostrarAcceso(msg, tipo){
    $('prUser').hidden = true;
    const u = store.get(KEY_ULTIMO); if (u) $('prCorreoIngreso').value = u;
    tabAcceso('ingreso'); mensajeAcceso(msg || '', tipo || 'info');
    mostrar('vAcceso');
  }
  function tabAcceso(cual){
    document.querySelectorAll('.pr-tab').forEach(t => t.classList.toggle('on', t.dataset.tab === cual));
    $('prFormIngreso').hidden = cual !== 'ingreso'; $('prFormRegistro').hidden = cual !== 'registro';
  }
  function mensajeAcceso(t, tipo){ const el = $('prAccesoMsg'); el.textContent = t; el.hidden = !t; el.className = 'pr-msg' + (tipo === 'info' ? ' info' : ''); }
  document.querySelectorAll('.pr-tab').forEach(t => t.addEventListener('click', () => { tabAcceso(t.dataset.tab); mensajeAcceso(''); }));
  let ocupado = false;
  function entrar(op, correo, alError){
    if (ocupado) return;
    ocupado = true; mensajeAcceso('');
    document.querySelectorAll('.pr-form .pr-btn').forEach(b => { b.disabled = true; });
    op().then(() => { store.set(KEY_ULTIMO, correo); iniciar(); }, err => {
      if (err && err.tipo === 'red'){ modalRed(() => entrar(op, correo, alError)); return; }
      alError(err || {});
    }).finally(() => { ocupado = false; document.querySelectorAll('.pr-form .pr-btn').forEach(b => { b.disabled = false; }); });
  }
  $('prFormIngreso').addEventListener('submit', e => {
    e.preventDefault();
    const correo = $('prCorreoIngreso').value.trim().toLowerCase();
    if (!P.correoValido(correo)){ mensajeAcceso('Usa tu correo corporativo @cemex.com o @ext.cemex.com.'); return; }
    entrar(() => P.ingresar(correo), correo, err => {
      if (err.error === 'no_registrado'){ $('prCorreoRegistro').value = correo; tabAcceso('registro'); mensajeAcceso('Ese correo aún no está en POLARIS. Escribe tu nombre para crear la cuenta.', 'info'); $('prNombreRegistro').focus(); }
      else mensajeAcceso(err.mensaje || 'No pudimos ingresar. Intenta de nuevo.');
    });
  });
  $('prFormRegistro').addEventListener('submit', e => {
    e.preventDefault();
    const nombre = $('prNombreRegistro').value.trim(), correo = $('prCorreoRegistro').value.trim().toLowerCase();
    if (nombre.length < 2){ mensajeAcceso('Escribe tu nombre completo.'); return; }
    if (!P.correoValido(correo)){ mensajeAcceso('Usa tu correo corporativo @cemex.com o @ext.cemex.com.'); return; }
    entrar(() => P.registrar(nombre, correo), correo, err => {
      if (err.error === 'ya_registrado'){ $('prCorreoIngreso').value = correo; tabAcceso('ingreso'); mensajeAcceso('Ese correo ya está registrado. Pulsa "Entrar".', 'info'); }
      else mensajeAcceso(err.mensaje || 'No pudimos crear tu cuenta. Intenta de nuevo.');
    });
  });
  $('prSalir').addEventListener('click', () => { detener(); P.salir(); mostrarAcceso(''); });

  /* ---------------- Estado en vivo ---------------- */
  let datos = null, llave = null, timer = null, activo = false, fallos = 0, seleccion = null, idxFrase = 0, timerFrase = null;
  const persona = id => datos.participantes.find(p => p.id === id);

  function detener(){ activo = false; clearTimeout(timer); clearInterval(timerFrase); timerFrase = null; llave = null; }
  function programar(){ clearTimeout(timer); if (activo) timer = setTimeout(consultar, document.hidden ? CADA_OCULTO_MS : CADA_MS); }
  function consultar(entrando){
    clearTimeout(timer);
    return api(entrando ? '/premios/entrar' : '/premios/estado').then(d => {
      fallos = 0; toast('');
      aplicar(d);
      programar();
    }, err => {
      if (errorComun(err)) return;
      if (err && err.tipo === 'red'){
        fallos++;
        if (entrando && !datos){ modalRed(() => consultar(true)); return; }
        if (fallos >= 2) toast('Reconectando…');
        programar(); return;
      }
      toast((err && err.mensaje) || 'Algo falló. Reintentando…');
      programar();
    });
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && activo) consultar(); });

  function iniciar(){
    if (!clave){ mostrarClave(); return; }
    if (!P.getToken()){ mostrarAcceso(''); return; }
    cargando('Entrando a la ceremonia…');
    activo = true;
    consultar(true);
  }

  function aplicar(d){
    datos = d;
    const yo = d.yo ? persona(d.yo) : null;
    const u = P.getUsuario();
    $('prYo').innerHTML = yo ? `Eres <strong>${esc(yo.corto)}</strong>` : (u ? `Hola, <strong>${esc(u.nombre)}</strong>` : '');
    $('prUser').hidden = false;

    let vista;
    if (!d.yo) vista = 'quien';
    else if (d.fase === 'fin') vista = 'fin';
    else if (!d.categoria || d.fase === 'espera') vista = 'sala';
    else if (d.fase === 'votando') vista = d.mi_voto ? 'votado' : 'votar';
    else vista = d.mi_voto ? 'cerrada_ok' : 'cerrada_sin';
    const nueva = [vista, d.categoria ? d.categoria.id : 0].join('|');
    const cambio = nueva !== llave;
    llave = nueva;
    if (vista !== 'sala' && timerFrase){ clearInterval(timerFrase); timerFrase = null; }

    if (vista === 'quien') pintarQuien();
    else if (vista === 'sala') pintarSala(cambio);
    else if (vista === 'votar') pintarVotar(cambio);
    else pintarEstado(vista, cambio);
  }

  /* ---------------- ¿Quién eres? ---------------- */
  function pintarQuien(){
    $('prQuienGrid').innerHTML = datos.participantes.map(p => `<button type="button" class="pr-card" data-soy="${p.id}"${p.tomado ? ' disabled' : ''}>
      ${avatar(p)}<span>${esc(p.corto)}</span><small>${p.tomado ? 'Ya lo eligieron' : esc(p.nombre)}</small></button>`).join('');
    mostrar('vQuien');
  }
  $('prQuienGrid').addEventListener('click', e => {
    const b = e.target.closest('[data-soy]'); if (!b || b.disabled) return;
    const p = persona(Number(b.dataset.soy));
    alCerrarModal = () => elegirme(p);
    abrirModal(`¿Eres ${p.corto}?`, `${avatar(p)}<p>Esto no se puede cambiar después. Si no eres tú, el karma navideño se encarga.</p>
      <div class="pr-fila"><button type="button" class="pr-btn sec" data-cerrar>No, me equivoqué</button><button type="button" class="pr-btn" data-ok>Sí, soy yo</button></div>`);
  });
  function elegirme(p){
    cerrarModal();
    api('/premios/soy', { participante_id:p.id }).then(() => consultar(), err => {
      if (errorComun(err)) return;
      if (err && err.tipo === 'red'){ modalRed(() => elegirme(p)); return; }
      abrirModal('Uy, no se pudo', `<p>${esc((err && err.mensaje) || 'Intenta de nuevo.')}</p><div class="pr-fila"><button type="button" class="pr-btn" data-cerrar>Entendido</button></div>`);
      consultar();
    });
  }

  /* ---------------- Sala de espera ---------------- */
  function pintarSala(cambio){
    const empezo = !!datos.categoria;
    $('prSalaSticker').textContent = empezo ? 'Pausa para el café' : 'Sala de juntas';
    $('prSalaTit').textContent = empezo ? 'Ya viene la siguiente…' : 'Esperando al host…';
    if (cambio || !timerFrase){
      $('prFrase').textContent = FRASES[idxFrase % FRASES.length];
      ponerMeme('prMemeBox', 'prMeme', true);
      clearInterval(timerFrase);
      timerFrase = setInterval(() => {
        idxFrase++; $('prFrase').textContent = FRASES[idxFrase % FRASES.length];
        if (idxFrase % 2 === 0) ponerMeme('prMemeBox', 'prMeme', true);   // meme nuevo cada 14 s
      }, 7000);
    }
    mostrar('vSala');
  }

  /* ---------------- Votar ---------------- */
  function pintarVotar(cambio){
    const c = datos.categoria;
    if (!cambio && vistaActual === 'vVotar') return;   // no redibujar: se perdería la selección
    seleccion = null;
    $('prCatNum').textContent = `Categoría ${c.numero} de ${datos.total_categorias}`;
    $('prCatTit').textContent = c.titulo;
    $('prCatDesc').textContent = c.desc;
    const candidatos = c.elegibles.filter(id => id !== datos.yo).map(persona);
    $('prVotoGrid').innerHTML = candidatos.map(p => `<button type="button" class="pr-card" role="radio" aria-checked="false" data-voto="${p.id}">${avatar(p, 120)}<span class="pr-card-nombre">${esc(p.corto)}</span></button>`).join('');
    actualizarBarra();
    mostrar('vVotar');
  }
  function actualizarBarra(){
    const p = seleccion ? persona(seleccion) : null;
    $('prEleccion').textContent = p ? p.corto : 'Elige a alguien';
    $('prConfirmar').disabled = !p;
  }
  $('prVotoGrid').addEventListener('click', e => {
    const b = e.target.closest('[data-voto]'); if (!b) return;
    seleccion = Number(b.dataset.voto);
    $('prVotoGrid').querySelectorAll('[data-voto]').forEach(x => {
      const on = x === b; x.classList.toggle('sel', on); x.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    actualizarBarra();
  });
  $('prConfirmar').addEventListener('click', () => {
    if (!seleccion) return;
    const p = persona(seleccion), c = datos.categoria;
    alCerrarModal = () => votar(c.id, p.id);
    abrirModal('¿Final final?', `${avatar(p)}<p>Vas a votar por <strong>${esc(p.corto)}</strong> en<br><strong>${esc(c.titulo)}</strong>.</p><p>Después no hay vuelta atrás.</p>
      <div class="pr-fila"><button type="button" class="pr-btn sec" data-cerrar>Pensarlo mejor</button><button type="button" class="pr-btn" data-ok>Sí, votar</button></div>`);
  });
  function votar(catId, candId){
    cerrarModal();
    $('prConfirmar').disabled = true;
    api('/premios/votar', { categoria_id:catId, candidato_id:candId }).then(() => consultar(), err => {
      $('prConfirmar').disabled = false;
      if (errorComun(err)) return;
      if (err && err.tipo === 'red'){ modalRed(() => votar(catId, candId)); return; }
      if (err && (err.error === 'votacion_cerrada' || err.error === 'ya_votaste')) toast(err.mensaje);
      else abrirModal('Uy, no se pudo', `<p>${esc((err && err.mensaje) || 'Intenta de nuevo.')}</p><div class="pr-fila"><button type="button" class="pr-btn" data-cerrar>Entendido</button></div>`);
      consultar();
    });
  }

  /* ---------------- Voto registrado / cerrada / fin ---------------- */
  const ESTADOS = {
    votado:      { sello:'', texto:'Aprobado', sticker:'Voto registrado', tit:'Voto en la urna', txt:null },
    cerrada_ok:  { sello:'oro', texto:'Archivado', sticker:'Votación cerrada', tit:'Se cerró la urna', txt:'Tu voto quedó adentro. Atento: ya viene la siguiente categoría.' },
    cerrada_sin: { sello:'rojo', texto:'Fuera de plazo', sticker:'Votación cerrada', tit:'Te dejó el bus', txt:'Esta categoría se cerró sin tu voto. Ponte pilas para la siguiente.' },
    fin:         { sello:'rojo', texto:'Caso cerrado', sticker:'Fin de la votación', tit:'Se acabó lo que se daba', txt:'Ahora sí: ojos a la pantalla grande. Que suenen los redoblantes.' }
  };
  function pintarEstado(vista, cambio){
    const e = ESTADOS[vista];
    if (cambio){
      $('prSello').className = 'pr-sello' + (e.sello ? ' ' + e.sello : '');
      $('prSello').textContent = e.texto;
      ponerMeme('prMemeEstadoBox', 'prMemeEstado', false);
      $('prEstadoSticker').textContent = e.sticker;
      $('prEstadoTit').textContent = e.tit;
      $('prEstadoTxt').textContent = e.txt || `${azar(VOTADO)} Ahora a esperar que el resto se decida.`;
    }
    mostrar('vEstado');
  }

  iniciar();
})();
