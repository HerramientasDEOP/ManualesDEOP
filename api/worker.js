// ===== API de la plataforma de manuales CEMEX — Fase 1 =====
const DIAS_SESION = 90;        // cuánto dura la sesión guardada en el navegador
const MIN_REGRESO = 30;        // si vuelve tras 30+ min sin actividad, cuenta como nuevo acceso
const MIN_DEDUP_CONSULTA = 10; // no contar 2 veces el mismo manual en menos de 10 min

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
        if (request.method === 'GET' && path === '/activar') {
      return new Response(`<!doctype html><html lang="es"><head><meta charset="utf-8">
   <meta name="viewport" content="width=device-width,initial-scale=1"><title>Conexión activada</title></head>
   <body style="font-family:Segoe UI,Arial,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f4f6fa">
   <div style="background:#fff;padding:32px 40px;border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,.08);text-align:center">
   <div style="font-size:48px">OKAY</div><h2 style="color:#173a70;margin:8px 0">Conexión activada</h2>
   <p style="color:#555">Ya puedes cerrar esta pestaña y volver al manual.</p></div>
   <script>setTimeout(function(){ window.close(); }, 1500);</script></body></html>`,
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }

    try {
      if (request.method === 'GET' && (path === '/' || path === '/health')) {
        const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM usuarios').first();
        return json({ ok: true, servicio: 'manuales-api', usuarios: r.n });
      }
      if (request.method !== 'POST') return json({ ok: false, error: 'metodo_no_permitido' }, 405);

      let body;
      try { body = await request.json(); } catch { return json({ ok: false, error: 'json_invalido' }, 400); }
      const ua = (request.headers.get('User-Agent') || '').slice(0, 300);

      if (path.startsWith('/admin/')) return await admin(env, path, body);

      switch (path) {
        case '/anon-view':   return await visitaAnonima(env, body);
        case '/register':    return await registrar(env, body, ua);
        case '/login':       return await login(env, body, ua);
        case '/session':     return await sesion(env, body);
        case '/manual-view': return await consultaManual(env, body);
        case '/logout':      return await logout(env, body);
        case '/ayuda/faqs':         return await faqsPublicas(env);
        case '/ayuda/faq-voto':     return await votarFaq(env, body);
        case '/preguntas/crear':    return await crearPregunta(env, body);
        case '/preguntas/mias':     return await misPreguntas(env, body);
        case '/preguntas/detalle':  return await detallePregunta(env, body);
        case '/preguntas/responder': return await responderUsuario(env, body);
        case '/preguntas/calificar': return await calificarPregunta(env, body);
        case '/preguntas/cerrar':   return await cerrarPregunta(env, body);
        case '/coliseo/estado':      return await coliseoEstado(env, body);
        case '/coliseo/iniciar':     return await coliseoIniciar(env, body);
        case '/coliseo/responder':   return await coliseoResponder(env, body);
        case '/coliseo/herramienta': return await coliseoHerramienta(env, body);
        case '/coliseo/tabla':       return await coliseoTabla(env, body);
        case '/premios/entrar':      return await premiosEstado(env, body, true);
        case '/premios/estado':      return await premiosEstado(env, body, false);
        case '/premios/soy':         return await premiosSoy(env, body);
        case '/premios/votar':       return await premiosVotar(env, body);
        default:            return json({ ok: false, error: 'ruta_no_existe' }, 404);
      }
    } catch (e) {
      return json({ ok: false, error: 'error_servidor', detalle: String(e && e.message || e) }, 500);
    }
  },
};

// ---------- Rutas ----------
async function registrar(env, body, ua) {
  const nombre = limpiarNombre(body.nombre);
  const email = limpiarEmail(body.email);
  if (!nombre) return json({ ok: false, error: 'nombre_invalido', mensaje: 'Escribe tu nombre (mínimo 2 letras).' }, 400);
  if (!email) return json({ ok: false, error: 'correo_invalido', mensaje: 'Usa tu correo corporativo @cemex.com o @ext.cemex.com.' }, 400);

  const existe = await env.DB.prepare('SELECT id FROM usuarios WHERE email = ?').bind(email).first();
  if (existe) return json({ ok: false, error: 'ya_registrado', mensaje: 'Este correo ya está registrado. Ingresa solo con tu correo.' }, 409);

  let usuarioId;
  try {
    const ins = await env.DB.prepare("INSERT INTO usuarios (nombre, email, ultimo_acceso) VALUES (?, ?, datetime('now'))")
      .bind(nombre, email).run();
    usuarioId = ins.meta.last_row_id;
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) {
      return json({ ok: false, error: 'ya_registrado', mensaje: 'Este correo ya está registrado. Ingresa solo con tu correo.' }, 409);
    }
    throw e;
  }
  const token = await crearSesion(env, usuarioId, 'registro', ua);
  return json({ ok: true, token, usuario: { nombre, email } });
}

async function login(env, body, ua) {
  const email = limpiarEmail(body.email);
  if (!email) return json({ ok: false, error: 'correo_invalido', mensaje: 'Usa tu correo corporativo @cemex.com o @ext.cemex.com.' }, 400);

  const u = await env.DB.prepare('SELECT id, nombre, email FROM usuarios WHERE email = ?').bind(email).first();
  if (!u) return json({ ok: false, error: 'no_registrado', mensaje: 'Este correo no está registrado. Regístrate primero.' }, 404);

  await env.DB.prepare("UPDATE usuarios SET ultimo_acceso = datetime('now') WHERE id = ?").bind(u.id).run();
  const token = await crearSesion(env, u.id, 'login', ua);
  return json({ ok: true, token, usuario: { nombre: u.nombre, email: u.email } });
}

async function sesion(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return json({ ok: false, error: 'sesion_invalida' }, 401);

  const stmts = [
    env.DB.prepare("UPDATE sesiones SET ultima_actividad = datetime('now') WHERE token = ?").bind(s.token),
    env.DB.prepare("UPDATE usuarios SET ultimo_acceso = datetime('now') WHERE id = ?").bind(s.usuario_id),
  ];
  if (s.inactivo) {
    stmts.push(env.DB.prepare("INSERT INTO accesos (usuario_id, tipo) VALUES (?, 'regreso')").bind(s.usuario_id));
  }
  await env.DB.batch(stmts);
  return json({ ok: true, usuario: { nombre: s.nombre, email: s.email } });
}

async function consultaManual(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return json({ ok: false, error: 'sesion_invalida' }, 401);

  const manual = limpiarTexto(body.manual, 60);
  const seccion = limpiarTexto(body.seccion, 80);
  if (!manual) return json({ ok: false, error: 'manual_invalido' }, 400);

  const reciente = await env.DB.prepare(
    `SELECT id FROM consultas_manual
     WHERE usuario_id = ? AND manual = ? AND IFNULL(seccion, '') = IFNULL(?, '')
       AND fecha > datetime('now', ?) LIMIT 1`
  ).bind(s.usuario_id, manual, seccion, `-${MIN_DEDUP_CONSULTA} minutes`).first();

  const stmts = [env.DB.prepare("UPDATE sesiones SET ultima_actividad = datetime('now') WHERE token = ?").bind(s.token)];
  if (!reciente) {
    stmts.push(env.DB.prepare('INSERT INTO consultas_manual (usuario_id, manual, seccion) VALUES (?, ?, ?)')
      .bind(s.usuario_id, manual, seccion));
  }
  await env.DB.batch(stmts);
  return json({ ok: true, registrado: !reciente });
}

async function logout(env, body) {
  if (typeof body.token === 'string') {
    await env.DB.prepare('DELETE FROM sesiones WHERE token = ?').bind(body.token).run();
  }
  return json({ ok: true });
}

// Visita de alguien que entró con "Entrar sin registrarme": sin datos personales.
async function visitaAnonima(env, body) {
  const manual = limpiarTexto(body.manual, 60);
  const seccion = limpiarTexto(body.seccion, 80);
  if (!manual) return json({ ok: false, error: 'manual_invalido' }, 400);
  await env.DB.prepare('INSERT INTO visitas_anonimas (manual, seccion) VALUES (?, ?)').bind(manual, seccion).run();
  return json({ ok: true });
}

// ---------- Admin (Fase 3: dashboard de métricas) ----------
// Fechas en D1: UTC 'YYYY-MM-DD HH:MM:SS'. Colombia = UTC-5 (sin horario de verano).
// Todo lo que se agrupa o se devuelve para mostrar va por col(fecha) = datetime(fecha, '-5 hours').
// Los filtros desde/hasta llegan como fecha de Colombia y se convierten a un rango UTC
// (fecha >= inicio AND fecha < fin) para poder usar los índices.
const ESPERA_CLAVE_MALA_MS = 800;
const MAX_DIAS_SERIE = 1100;
const col = (campo) => `datetime(${campo}, '-5 hours')`;

async function admin(env, path, body) {
  if (!env.ADMIN_KEY) return json({ ok: false, error: 'admin_no_configurado', mensaje: 'Falta configurar ADMIN_KEY en Cloudflare.' }, 500);
  if (!(await claveValida(body.clave, env.ADMIN_KEY))) {
    await new Promise((r) => setTimeout(r, ESPERA_CLAVE_MALA_MS));
    return json({ ok: false, error: 'clave_invalida', mensaje: 'Clave incorrecta.' }, 401);
  }
  switch (path) {
    case '/admin/resumen':  return await adminResumen(env, body);
    case '/admin/usuarios': return await adminUsuarios(env, body);
    case '/admin/usuario':  return await adminUsuario(env, body);
    case '/admin/preguntas':         return await adminPreguntas(env, body);
    case '/admin/pregunta':          return await adminPregunta(env, body);
    case '/admin/pregunta-responder': return await adminResponder(env, body);
    case '/admin/pregunta-estado':   return await adminEstado(env, body);
    case '/admin/faqs':              return await adminFaqs(env);
    case '/admin/faq-guardar':       return await adminFaqGuardar(env, body);
    case '/admin/coliseo':           return await adminColiseo(env, body);
    case '/admin/coliseo-guardar':   return await adminColiseoGuardar(env, body);
    case '/admin/coliseo-borrar':    return await adminColiseoBorrar(env, body);
    case '/admin/premios':           return await adminPremios(env);
    case '/admin/premios-control':   return await adminPremiosControl(env, body);
    case '/admin/premios-desempate': return await adminPremiosDesempate(env, body);
    case '/admin/premios-borrar':    return await adminPremiosBorrar(env, body);
    default:                return json({ ok: false, error: 'ruta_no_existe' }, 404);
  }
}

// Compara en tiempo constante (hash SHA-256 de ambas para igualar longitudes).
async function claveValida(clave, real) {
  if (typeof clave !== 'string' || !clave || clave.length > 200) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(clave)),
    crypto.subtle.digest('SHA-256', enc.encode(real)),
  ]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let dif = 0;
  for (let i = 0; i < x.length; i++) dif |= x[i] ^ y[i];
  return dif === 0;
}

function hoyColombia() {
  return new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}
function fechaValida(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + 'T00:00:00Z')) ? v : null;
}
function sumarDias(ymd, n) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function lunesDe(ymd) {
  const d = new Date(ymd + 'T00:00:00Z');
  return sumarDias(ymd, -((d.getUTCDay() + 6) % 7));
}

// Rango de fechas de Colombia -> límites UTC. Sin "desde" = desde el primer dato registrado.
async function rango(env, body) {
  const hasta = fechaValida(body.hasta) || hoyColombia();
  let desde = fechaValida(body.desde);
  if (!desde) {
    const r = await env.DB.prepare(
      `SELECT MIN(f) AS f FROM (
         SELECT MIN(creado_en) AS f FROM usuarios
         UNION ALL SELECT MIN(fecha) FROM accesos
         UNION ALL SELECT MIN(fecha) FROM consultas_manual
         UNION ALL SELECT MIN(fecha) FROM visitas_anonimas)`
    ).first();
    desde = r && r.f ? String(r.f).replace(' ', 'T') : null;
    desde = desde ? new Date(Date.parse(desde + 'Z') - 5 * 3600 * 1000).toISOString().slice(0, 10) : hasta;
  }
  if (desde > hasta) desde = hasta;
  if (sumarDias(desde, MAX_DIAS_SERIE) < hasta) desde = sumarDias(hasta, -MAX_DIAS_SERIE);
  // 00:00 de Colombia = 05:00 UTC
  const ini = `${desde} 05:00:00`;
  const fin = `${sumarDias(hasta, 1)} 05:00:00`;
  const manual = limpiarTexto(body.manual, 60);
  return { desde, hasta, ini, fin, manual };
}

async function adminResumen(env, body) {
  const R = await rango(env, body);
  const { ini, fin, manual } = R;
  const fm = manual ? ' AND manual = ?' : '';           // filtro de manual (solo consultas / visitas)
  const pm = manual ? [manual] : [];
  const q = (sql, ...p) => env.DB.prepare(sql).bind(...p);

  const res = await env.DB.batch([
    /* 0 */ q('SELECT COUNT(*) AS n FROM usuarios WHERE creado_en < ?', fin),
    /* 1 */ q('SELECT COUNT(*) AS n FROM usuarios WHERE creado_en >= ? AND creado_en < ?', ini, fin),
    /* 2 */ q(`SELECT COUNT(*) AS activos, SUM(CASE WHEN dias >= 2 THEN 1 ELSE 0 END) AS recurrentes FROM (
                SELECT usuario_id, COUNT(DISTINCT date(f)) AS dias FROM (
                  SELECT usuario_id, ${col('fecha')} AS f FROM accesos WHERE fecha >= ? AND fecha < ?
                  UNION ALL
                  SELECT usuario_id, ${col('fecha')} FROM consultas_manual WHERE fecha >= ? AND fecha < ?
                ) GROUP BY usuario_id)`, ini, fin, ini, fin),
    /* 3 */ q('SELECT COUNT(*) AS n FROM accesos WHERE fecha >= ? AND fecha < ?', ini, fin),
    /* 4 */ q(`SELECT COUNT(*) AS n, COUNT(DISTINCT usuario_id) AS personas FROM consultas_manual
               WHERE fecha >= ? AND fecha < ?${fm}`, ini, fin, ...pm),
    /* 5 */ q(`SELECT COUNT(*) AS n FROM visitas_anonimas WHERE fecha >= ? AND fecha < ?${fm}`, ini, fin, ...pm),
    /* 6 */ q(`SELECT date(${col('fecha')}) AS dia, COUNT(*) AS n FROM accesos
               WHERE fecha >= ? AND fecha < ? GROUP BY dia`, ini, fin),
    /* 7 */ q(`SELECT date(${col('fecha')}) AS dia, COUNT(*) AS n FROM consultas_manual
               WHERE fecha >= ? AND fecha < ?${fm} GROUP BY dia`, ini, fin, ...pm),
    /* 8 */ q(`SELECT date(${col('fecha')}) AS dia, COUNT(*) AS n FROM visitas_anonimas
               WHERE fecha >= ? AND fecha < ?${fm} GROUP BY dia`, ini, fin, ...pm),
    /* 9 */ q(`SELECT date(${col('creado_en')}) AS dia, COUNT(*) AS n FROM usuarios
               WHERE creado_en >= ? AND creado_en < ? GROUP BY dia`, ini, fin),
    /* 10 */ q(`SELECT manual, IFNULL(seccion, '') AS seccion, COUNT(*) AS consultas, COUNT(DISTINCT usuario_id) AS personas
                FROM consultas_manual WHERE fecha >= ? AND fecha < ?${fm}
                GROUP BY manual, IFNULL(seccion, '') ORDER BY consultas DESC`, ini, fin, ...pm),
    /* 11 */ q(`SELECT CAST(strftime('%H', ${col('fecha')}) AS INTEGER) AS hora, COUNT(*) AS n FROM consultas_manual
                WHERE fecha >= ? AND fecha < ?${fm} GROUP BY hora`, ini, fin, ...pm),
    /* 12 */ q(`SELECT e.fecha, u.nombre, u.email, e.tipo, e.manual, e.seccion FROM (
                  SELECT ${col('fecha')} AS fecha, usuario_id, tipo, NULL AS manual, NULL AS seccion, fecha AS f_utc
                  FROM accesos WHERE fecha >= ? AND fecha < ?
                  UNION ALL
                  SELECT ${col('fecha')}, usuario_id, 'consulta', manual, seccion, fecha
                  FROM consultas_manual WHERE fecha >= ? AND fecha < ?${fm}
                ) e JOIN usuarios u ON u.id = e.usuario_id
                ORDER BY e.f_utc DESC LIMIT 50`, ini, fin, ini, fin, ...pm),
  ]);
  const rows = (i) => res[i].results || [];
  const uno = (i) => rows(i)[0] || {};

  const activos = uno(2).activos || 0;
  const consultas = uno(4).n || 0;
  const personasConsulta = uno(4).personas || 0;

  // Serie diaria con días en 0
  const mapa = (i) => Object.fromEntries(rows(i).map((r) => [r.dia, r.n]));
  const mA = mapa(6), mC = mapa(7), mV = mapa(8);
  const serie_diaria = [];
  for (let d = R.desde; d <= R.hasta; d = sumarDias(d, 1)) {
    serie_diaria.push({ dia: d, accesos: mA[d] || 0, consultas: mC[d] || 0, visitas_anonimas: mV[d] || 0 });
  }

  // Registros por semana (semana = lunes, hora de Colombia) con semanas en 0
  const porSemana = {};
  for (const r of rows(9)) { const s = lunesDe(r.dia); porSemana[s] = (porSemana[s] || 0) + r.n; }
  const registros_semanales = [];
  for (let s = lunesDe(R.desde); s <= R.hasta; s = sumarDias(s, 7)) {
    registros_semanales.push({ semana: s, nuevos: porSemana[s] || 0 });
  }

  const mH = Object.fromEntries(rows(11).map((r) => [r.hora, r.n]));
  const por_hora = Array.from({ length: 24 }, (_, h) => ({ hora: h, consultas: mH[h] || 0 }));

  return json({
    ok: true,
    rango: { desde: R.desde, hasta: R.hasta, manual: R.manual, zona: 'America/Bogota (UTC-5)' },
    kpis: {
      usuarios_total: uno(0).n || 0,
      usuarios_nuevos: uno(1).n || 0,
      usuarios_activos: activos,
      accesos: uno(3).n || 0,
      consultas,
      pct_recurrentes: activos ? Math.round((uno(2).recurrentes || 0) * 1000 / activos) / 10 : 0,
      consultas_por_usuario: personasConsulta ? Math.round(consultas * 10 / personasConsulta) / 10 : 0,
      visitas_anonimas: uno(5).n || 0,
    },
    serie_diaria,
    registros_semanales,
    por_manual: rows(10).map((r) => ({ ...r, seccion: r.seccion || null })),
    por_hora,
    actividad_reciente: rows(12),
  });
}

async function adminUsuarios(env, body) {
  const { ini, fin, desde, hasta } = await rango(env, body);
  const r = await env.DB.prepare(
    `SELECT u.id, u.nombre, u.email, ${col('u.creado_en')} AS creado_en,
            CASE WHEN u.ultimo_acceso IS NULL THEN NULL ELSE ${col('u.ultimo_acceso')} END AS ultimo_acceso,
            (SELECT COUNT(*) FROM accesos a WHERE a.usuario_id = u.id AND a.fecha >= ?1 AND a.fecha < ?2) AS accesos,
            (SELECT COUNT(*) FROM consultas_manual c WHERE c.usuario_id = u.id AND c.fecha >= ?1 AND c.fecha < ?2) AS consultas,
            (SELECT c.manual FROM consultas_manual c WHERE c.usuario_id = u.id AND c.fecha >= ?1 AND c.fecha < ?2
               GROUP BY c.manual ORDER BY COUNT(*) DESC, MAX(c.fecha) DESC LIMIT 1) AS manual_favorito
     FROM usuarios u WHERE u.creado_en < ?2
     ORDER BY u.ultimo_acceso DESC`
  ).bind(ini, fin).all();
  return json({ ok: true, rango: { desde, hasta }, usuarios: r.results || [] });
}

async function adminUsuario(env, body) {
  const id = Number(body.usuario_id);
  if (!Number.isInteger(id) || id <= 0) return json({ ok: false, error: 'usuario_invalido' }, 400);
  const [u, a, c] = await env.DB.batch([
    env.DB.prepare(
      `SELECT id, nombre, email, ${col('creado_en')} AS creado_en,
              CASE WHEN ultimo_acceso IS NULL THEN NULL ELSE ${col('ultimo_acceso')} END AS ultimo_acceso
       FROM usuarios WHERE id = ?`).bind(id),
    env.DB.prepare(`SELECT ${col('fecha')} AS fecha, tipo FROM accesos WHERE usuario_id = ? ORDER BY fecha DESC`).bind(id),
    env.DB.prepare(`SELECT ${col('fecha')} AS fecha, manual, seccion FROM consultas_manual WHERE usuario_id = ? ORDER BY fecha DESC`).bind(id),
  ]);
  const usuario = (u.results || [])[0];
  if (!usuario) return json({ ok: false, error: 'usuario_no_existe' }, 404);
  return json({ ok: true, usuario, accesos: a.results || [], consultas: c.results || [] });
}

// ---------- Centro de ayuda ----------
// Una pregunta es una conversación: `preguntas` guarda el caso y `pregunta_mensajes` cada mensaje.
// autor_tipo: 'usuario' | 'agente' | 'ia' | 'sistema'. Hoy responde 'agente' (panel admin).
// Para el asistente de IA: generar la respuesta con `faqs` como base de conocimiento y llamar a
// registrarRespuesta(env, id, { tipo: 'ia', nombre: 'Asistente POLARIS', contenido, metadatos }).
const CATALOGO = {
  POLARIS: ['Acceso y cuenta', 'Portal'],
  Eureka: ['Tiempo real', 'Histórico'],
  Orion: ['App', 'Tablero'],
  Locomboo: ['App', 'Tablero', 'Cemento - Cemento', 'Cemento - Caracolito', 'Cemento - Portería', 'Cemento - Nómina'],
};
const CATEGORIAS = ['uso', 'error', 'dato', 'sugerencia'];
const ESTADOS = ['abierta', 'en_proceso', 'respondida', 'cerrada'];
const MAX_PREGUNTAS_HORA = 8;
const MAX_MENSAJES_HORA = 30;
const NOMBRE_AGENTE = 'Equipo POLARIS';
const SIN_SESION = () => json({ ok: false, error: 'sesion_invalida', mensaje: 'Tu sesión terminó. Ingresa de nuevo para continuar.' }, 401);
const NO_EXISTE = () => json({ ok: false, error: 'pregunta_no_existe', mensaje: 'No encontramos esa pregunta.' }, 404);

// Texto de varias líneas: quita caracteres de control y exige un largo entre min y max.
function limpiarLargo(v, min, max) {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
  return t.length >= min && t.length <= max ? t : null;
}
const idValido = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

// Devuelve { herramienta, seccion } si la combinación existe en el catálogo; seccion puede ser null ("no estoy seguro").
function destinoValido(herramienta, seccion) {
  if (typeof herramienta !== 'string' || !Object.prototype.hasOwnProperty.call(CATALOGO, herramienta)) return null;
  if (seccion === null || seccion === undefined || seccion === '') return { herramienta, seccion: null };
  return CATALOGO[herramienta].includes(seccion) ? { herramienta, seccion } : null;
}

async function faqsPublicas(env) {
  const r = await env.DB.prepare(
    `SELECT id, herramienta, seccion, pregunta, respuesta, util_si, util_no
     FROM faqs WHERE activa = 1 ORDER BY herramienta, orden, id`).all();
  return json({ ok: true, faqs: r.results || [] });
}

async function votarFaq(env, body) {
  const id = idValido(body.faq_id);
  if (!id || typeof body.util !== 'boolean') return json({ ok: false, error: 'voto_invalido' }, 400);
  const campo = body.util ? 'util_si' : 'util_no';
  await env.DB.prepare(`UPDATE faqs SET ${campo} = ${campo} + 1 WHERE id = ? AND activa = 1`).bind(id).run();
  return json({ ok: true });
}

async function crearPregunta(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return SIN_SESION();
  const destino = destinoValido(body.herramienta, body.seccion);
  if (!destino) return json({ ok: false, error: 'herramienta_invalida', mensaje: 'Elige la herramienta sobre la que tienes la duda.' }, 400);
  const categoria = CATEGORIAS.includes(body.categoria) ? body.categoria : 'uso';
  const titulo = limpiarLargo(body.titulo, 5, 140);
  if (!titulo) return json({ ok: false, error: 'titulo_invalido', mensaje: 'Escribe tu pregunta (entre 5 y 140 caracteres).' }, 400);
  const detalle = body.detalle ? limpiarLargo(body.detalle, 0, 2000) : '';
  if (detalle === null) return json({ ok: false, error: 'detalle_invalido', mensaje: 'El detalle no puede pasar de 2000 caracteres.' }, 400);
  const pagina = limpiarTexto(body.pagina, 80);
  const origen = ['feed', 'herramienta', 'contexto', 'centro'].includes(body.origen) ? body.origen : 'centro';

  const rec = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM preguntas WHERE usuario_id = ? AND creada_en > datetime('now', '-1 hour')"
  ).bind(s.usuario_id).first();
  if (rec.n >= MAX_PREGUNTAS_HORA) {
    return json({ ok: false, error: 'demasiadas_preguntas', mensaje: 'Enviaste varias preguntas seguidas. Espera un momento antes de hacer otra.' }, 429);
  }
  const ins = await env.DB.prepare(
    `INSERT INTO preguntas (usuario_id, herramienta, seccion, pagina, categoria, titulo, detalle, origen)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(s.usuario_id, destino.herramienta, destino.seccion, pagina, categoria, titulo, detalle, origen).run();
  return json({ ok: true, id: ins.meta.last_row_id });
}

const CAMPOS_PREGUNTA = (p) => `${p}id, ${p}herramienta, ${p}seccion, ${p}pagina, ${p}categoria, ${p}titulo, ${p}detalle, ${p}estado, ${p}origen, ${p}calificacion,
  ${col(p + 'creada_en')} AS creada_en, ${col(p + 'actualizada_en')} AS actualizada_en,
  CASE WHEN ${p}respondida_en IS NULL THEN NULL ELSE ${col(p + 'respondida_en')} END AS respondida_en`;

async function misPreguntas(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return SIN_SESION();
  const r = await env.DB.prepare(
    `SELECT ${CAMPOS_PREGUNTA('p.')}, p.no_leido_usuario AS no_leido,
       (SELECT m.contenido FROM pregunta_mensajes m WHERE m.pregunta_id = p.id AND m.interno = 0 AND m.autor_tipo <> 'sistema'
        ORDER BY m.id DESC LIMIT 1) AS ultimo_mensaje
     FROM preguntas p WHERE p.usuario_id = ? ORDER BY p.actualizada_en DESC, p.id DESC LIMIT 200`
  ).bind(s.usuario_id).all();
  const preguntas = r.results || [];
  return json({ ok: true, preguntas, no_leidas: preguntas.filter((x) => x.no_leido).length });
}

async function preguntaDe(env, id, usuarioId) {
  return env.DB.prepare(`SELECT ${CAMPOS_PREGUNTA('')} FROM preguntas WHERE id = ? AND usuario_id = ?`).bind(id, usuarioId).first();
}
async function mensajesDe(env, id, conInternos) {
  const r = await env.DB.prepare(
    `SELECT id, autor_tipo, autor_nombre, contenido, interno, ${col('creado_en')} AS creado_en
     FROM pregunta_mensajes WHERE pregunta_id = ?${conInternos ? '' : ' AND interno = 0'} ORDER BY id`
  ).bind(id).all();
  return r.results || [];
}

async function detallePregunta(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return SIN_SESION();
  const id = idValido(body.id);
  const pregunta = id && await preguntaDe(env, id, s.usuario_id);
  if (!pregunta) return NO_EXISTE();
  const mensajes = await mensajesDe(env, id, false);
  await env.DB.prepare('UPDATE preguntas SET no_leido_usuario = 0 WHERE id = ?').bind(id).run();
  return json({ ok: true, pregunta, mensajes });
}

async function responderUsuario(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return SIN_SESION();
  const id = idValido(body.id);
  const pregunta = id && await preguntaDe(env, id, s.usuario_id);
  if (!pregunta) return NO_EXISTE();
  const contenido = limpiarLargo(body.contenido, 1, 2000);
  if (!contenido) return json({ ok: false, error: 'mensaje_invalido', mensaje: 'Escribe tu mensaje (máximo 2000 caracteres).' }, 400);
  const rec = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM pregunta_mensajes m JOIN preguntas p ON p.id = m.pregunta_id
     WHERE p.usuario_id = ? AND m.autor_tipo = 'usuario' AND m.creado_en > datetime('now', '-1 hour')`
  ).bind(s.usuario_id).first();
  if (rec.n >= MAX_MENSAJES_HORA) {
    return json({ ok: false, error: 'demasiados_mensajes', mensaje: 'Enviaste muchos mensajes seguidos. Espera un momento.' }, 429);
  }
  await env.DB.batch([
    env.DB.prepare("INSERT INTO pregunta_mensajes (pregunta_id, autor_tipo, autor_nombre, contenido) VALUES (?, 'usuario', ?, ?)")
      .bind(id, s.nombre, contenido),
    // Si ya estaba respondida o cerrada, vuelve a la bandeja del equipo.
    env.DB.prepare(
      `UPDATE preguntas SET no_leido_admin = 1, actualizada_en = datetime('now'), cerrada_en = NULL,
         estado = CASE WHEN estado IN ('respondida', 'cerrada') THEN 'en_proceso' ELSE estado END
       WHERE id = ?`).bind(id),
  ]);
  return json({ ok: true });
}

async function calificarPregunta(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return SIN_SESION();
  const id = idValido(body.id);
  const pregunta = id && await preguntaDe(env, id, s.usuario_id);
  if (!pregunta) return NO_EXISTE();
  if (typeof body.util !== 'boolean') return json({ ok: false, error: 'voto_invalido' }, 400);
  if (pregunta.estado !== 'respondida') return json({ ok: false, error: 'no_respondida', mensaje: 'Esta pregunta todavía no tiene una respuesta para calificar.' }, 409);
  if (body.util) {
    await env.DB.prepare(
      `UPDATE preguntas SET calificacion = 1, estado = 'cerrada', cerrada_en = datetime('now'), actualizada_en = datetime('now') WHERE id = ?`
    ).bind(id).run();
  } else {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO pregunta_mensajes (pregunta_id, autor_tipo, autor_nombre, contenido) VALUES (?, 'sistema', 'POLARIS', ?)")
        .bind(id, 'La respuesta no resolvió la duda. El caso volvió a revisión.'),
      env.DB.prepare(
        `UPDATE preguntas SET calificacion = -1, estado = 'en_proceso', no_leido_admin = 1, actualizada_en = datetime('now') WHERE id = ?`
      ).bind(id),
    ]);
  }
  return json({ ok: true });
}

async function cerrarPregunta(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return SIN_SESION();
  const id = idValido(body.id);
  const pregunta = id && await preguntaDe(env, id, s.usuario_id);
  if (!pregunta) return NO_EXISTE();
  await env.DB.prepare(
    `UPDATE preguntas SET estado = 'cerrada', cerrada_en = datetime('now'), actualizada_en = datetime('now'), no_leido_admin = 0 WHERE id = ?`
  ).bind(id).run();
  return json({ ok: true });
}

// Único punto por donde entra una respuesta (hoy el panel admin; mañana también el asistente de IA).
async function registrarRespuesta(env, id, r) {
  const stmts = [env.DB.prepare(
    'INSERT INTO pregunta_mensajes (pregunta_id, autor_tipo, autor_nombre, contenido, interno, metadatos) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(id, r.tipo, r.nombre, r.contenido, r.interno ? 1 : 0, r.metadatos ? JSON.stringify(r.metadatos) : null)];
  if (!r.interno) {
    stmts.push(env.DB.prepare(
      `UPDATE preguntas SET estado = 'respondida', respondida_en = COALESCE(respondida_en, datetime('now')),
         actualizada_en = datetime('now'), cerrada_en = NULL, no_leido_usuario = 1, no_leido_admin = 0 WHERE id = ?`
    ).bind(id));
  }
  await env.DB.batch(stmts);
}

async function adminPreguntas(env, body) {
  const donde = [], params = [];
  if (ESTADOS.includes(body.estado)) { donde.push('p.estado = ?'); params.push(body.estado); }
  if (typeof body.herramienta === 'string' && CATALOGO[body.herramienta]) { donde.push('p.herramienta = ?'); params.push(body.herramienta); }
  const q = limpiarTexto(body.q, 80);
  if (q) {
    const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
    donde.push("(p.titulo LIKE ? ESCAPE '\\' OR p.detalle LIKE ? ESCAPE '\\' OR u.nombre LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\')");
    params.push(like, like, like, like);
  }
  const where = donde.length ? 'WHERE ' + donde.join(' AND ') : '';
  const [lista, est, por, tiempos] = await env.DB.batch([
    env.DB.prepare(
      `SELECT ${CAMPOS_PREGUNTA('p.')}, p.no_leido_admin AS no_leido, u.nombre, u.email
       FROM preguntas p JOIN usuarios u ON u.id = p.usuario_id ${where}
       ORDER BY p.no_leido_admin DESC, p.actualizada_en DESC, p.id DESC LIMIT 300`).bind(...params),
    env.DB.prepare('SELECT estado, COUNT(*) AS n FROM preguntas GROUP BY estado'),
    env.DB.prepare('SELECT herramienta, COUNT(*) AS n FROM preguntas GROUP BY herramienta ORDER BY n DESC'),
    env.DB.prepare(
      `SELECT AVG((julianday(respondida_en) - julianday(creada_en)) * 24) AS horas,
              SUM(CASE WHEN calificacion = 1 THEN 1 ELSE 0 END) AS util_si,
              SUM(CASE WHEN calificacion = -1 THEN 1 ELSE 0 END) AS util_no
       FROM preguntas`),
  ]);
  const t = (tiempos.results || [])[0] || {};
  return json({
    ok: true,
    preguntas: lista.results || [],
    por_estado: Object.fromEntries((est.results || []).map((r) => [r.estado, r.n])),
    por_herramienta: por.results || [],
    horas_primera_respuesta: t.horas == null ? null : Math.round(t.horas * 10) / 10,
    util_si: t.util_si || 0,
    util_no: t.util_no || 0,
  });
}

async function adminPregunta(env, body) {
  const id = idValido(body.id);
  const pregunta = id && await env.DB.prepare(
    `SELECT ${CAMPOS_PREGUNTA('p.')}, p.faq_id, u.nombre, u.email FROM preguntas p JOIN usuarios u ON u.id = p.usuario_id WHERE p.id = ?`
  ).bind(id).first();
  if (!pregunta) return NO_EXISTE();
  const mensajes = await mensajesDe(env, id, true);
  await env.DB.prepare('UPDATE preguntas SET no_leido_admin = 0 WHERE id = ?').bind(id).run();
  return json({ ok: true, pregunta, mensajes });
}

async function adminResponder(env, body) {
  const id = idValido(body.id);
  const existe = id && await env.DB.prepare('SELECT id FROM preguntas WHERE id = ?').bind(id).first();
  if (!existe) return NO_EXISTE();
  const contenido = limpiarLargo(body.contenido, 1, 4000);
  if (!contenido) return json({ ok: false, error: 'mensaje_invalido', mensaje: 'Escribe la respuesta (máximo 4000 caracteres).' }, 400);
  await registrarRespuesta(env, id, { tipo: 'agente', nombre: NOMBRE_AGENTE, contenido, interno: body.interno === true });
  return json({ ok: true });
}

async function adminEstado(env, body) {
  const id = idValido(body.id);
  if (!id || !ESTADOS.includes(body.estado)) return json({ ok: false, error: 'estado_invalido', mensaje: 'Estado no válido.' }, 400);
  const r = await env.DB.prepare(
    `UPDATE preguntas SET estado = ?, actualizada_en = datetime('now'),
       cerrada_en = CASE WHEN ? = 'cerrada' THEN datetime('now') ELSE NULL END WHERE id = ?`
  ).bind(body.estado, body.estado, id).run();
  if (!r.meta.changes) return NO_EXISTE();
  return json({ ok: true });
}

async function adminFaqs(env) {
  const r = await env.DB.prepare(
    `SELECT id, herramienta, seccion, pregunta, respuesta, activa, util_si, util_no, pregunta_origen_id
     FROM faqs ORDER BY herramienta, orden, id`).all();
  return json({ ok: true, faqs: r.results || [] });
}

async function adminFaqGuardar(env, body) {
  const destino = destinoValido(body.herramienta, body.seccion);
  if (!destino) return json({ ok: false, error: 'herramienta_invalida', mensaje: 'Elige la herramienta de la pregunta frecuente.' }, 400);
  const pregunta = limpiarLargo(body.pregunta, 5, 200);
  const respuesta = limpiarLargo(body.respuesta, 5, 4000);
  if (!pregunta || !respuesta) return json({ ok: false, error: 'faq_invalida', mensaje: 'Escribe la pregunta y la respuesta.' }, 400);
  const activa = body.activa === false ? 0 : 1;
  const id = idValido(body.id);
  const origen = idValido(body.pregunta_origen_id);
  try {
    if (id) {
      const r = await env.DB.prepare(
        `UPDATE faqs SET herramienta = ?, seccion = ?, pregunta = ?, respuesta = ?, activa = ?, actualizada_en = datetime('now') WHERE id = ?`
      ).bind(destino.herramienta, destino.seccion, pregunta, respuesta, activa, id).run();
      if (!r.meta.changes) return json({ ok: false, error: 'faq_no_existe', mensaje: 'No encontramos esa pregunta frecuente.' }, 404);
      return json({ ok: true, id });
    }
    const ins = await env.DB.prepare(
      'INSERT INTO faqs (herramienta, seccion, pregunta, respuesta, activa, pregunta_origen_id) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(destino.herramienta, destino.seccion, pregunta, respuesta, activa, origen).run();
    const nuevo = ins.meta.last_row_id;
    if (origen) await env.DB.prepare('UPDATE preguntas SET faq_id = ? WHERE id = ?').bind(nuevo, origen).run();
    return json({ ok: true, id: nuevo });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) {
      return json({ ok: false, error: 'faq_repetida', mensaje: 'Ya existe una pregunta frecuente igual para esa herramienta.' }, 409);
    }
    throw e;
  }
}

// ---------- El Coliseo: retos semanales ----------
// Cada reto es una pregunta de opción múltiple abierta de lunes 00:00 a domingo 23:59 (hora de Colombia).
// El tiempo lo mide el servidor: empieza cuando termina la cuenta regresiva (inicio_ms) y para al responder.
// La respuesta correcta nunca sale del servidor mientras el reto está abierto.
// Puntos: correcta = 1000 + bono de velocidad (500 al instante, baja hasta 0 a los 30 min); incorrecta = 100 por participar.
// Desde el Reto #3: + bono de llegada para las 10 primeras respuestas correctas (500 … 50).
const COLISEO = {
  PUNTOS_CORRECTA: 1000,
  BONO_MAX: 500,
  BONO_MS: 30 * 60 * 1000,
  PUNTOS_PARTICIPACION: 100,
  CUENTA_MS: 3000,          // la pregunta aparece al terminar la cuenta 3, 2, 1
  GRACIA_MS: 2 * 60 * 1000, // margen para enviar si el reto cierra mientras alguien responde
  TOP_TABLA: 100,
  // Bono de llegada (desde el Reto #3, diciembre): las 10 primeras respuestas CORRECTAS del reto,
  // por hora de envío, ganan 500, 450, 400 … 50 (baja 50 por puesto). Se calcula al vuelo: no se guarda.
  LLEGADA_DESDE_RETO: 3,
  LLEGADA_MAX: 500,
  LLEGADA_PASO: 50,
  LLEGADA_CUPOS: 10,
};
const HERRAMIENTAS_COLISEO = ['Orion', 'Locomboo', 'Eureka Histórico', 'Eureka Tiempo real'];
// Puesto de llegada (0 = primero) entre las respuestas correctas del mismo reto; empate exacto → el intento más antiguo.
const LLEGADA_SQL = `(SELECT COUNT(*) FROM coliseo_intentos j WHERE j.reto_id = i.reto_id AND j.opcion = r.correcta
    AND j.respondido_ms IS NOT NULL AND (j.respondido_ms < i.respondido_ms OR (j.respondido_ms = i.respondido_ms AND j.id < i.id)))`;
const BONO_LLEGADA_SQL = `(CASE WHEN i.opcion = r.correcta AND r.numero >= ${COLISEO.LLEGADA_DESDE_RETO} AND ${LLEGADA_SQL} < ${COLISEO.LLEGADA_CUPOS}
    THEN ${COLISEO.LLEGADA_MAX} - ${COLISEO.LLEGADA_PASO} * ${LLEGADA_SQL} ELSE 0 END)`;
const PUNTOS_SQL = `(CASE WHEN i.opcion = r.correcta
    THEN ${COLISEO.PUNTOS_CORRECTA} + CAST(${COLISEO.BONO_MAX} * MAX(0, 1 - i.tiempo_ms * 1.0 / ${COLISEO.BONO_MS}) AS INTEGER)
    ELSE ${COLISEO.PUNTOS_PARTICIPACION} END + ${BONO_LLEGADA_SQL})`;

function estadoReto(r, ahora) {
  if (ahora < r.abre_ms) return 'proximo';
  if (ahora > r.cierra_ms) return 'cerrado';
  return r.publicado ? 'abierto' : 'pendiente';
}
// Temporadas: cada reto suma al acumulado de su mes (columna coliseo_retos.temporada).
const temporadaDe = (r) => r.temporada || 'General';
function porTemporada(retos) {   // retos ya ordenados por número; las temporadas quedan en ese orden
  const m = new Map();
  for (const r of retos) { const t = temporadaDe(r); if (!m.has(t)) m.set(t, []); m.get(t).push(r); }
  return [...m.entries()].map(([nombre, lista]) => ({ nombre, lista }));
}
const opcionesDe = (r) => { try { const o = JSON.parse(r.opciones || '[]'); return Array.isArray(o) ? o : []; } catch { return []; } };

// Posiciones de un reto: más puntos primero; a igual puntaje, menor tiempo; luego quien respondió antes.
async function rankingReto(env, retoId, conCorreo) {
  const r = await env.DB.prepare(
    `SELECT i.usuario_id, u.nombre${conCorreo ? ', u.email' : ''}, i.opcion, i.tiempo_ms, i.respondido_ms, i.herramientas,
            (i.opcion = r.correcta) AS correcta, ${PUNTOS_SQL} AS puntos, ${BONO_LLEGADA_SQL} AS bono_llegada
     FROM coliseo_intentos i JOIN usuarios u ON u.id = i.usuario_id JOIN coliseo_retos r ON r.id = i.reto_id
     WHERE i.reto_id = ? AND i.respondido_ms IS NOT NULL
     ORDER BY puntos DESC, i.tiempo_ms ASC, i.respondido_ms ASC`
  ).bind(retoId).all();
  return (r.results || []).map((x, n) => ({ ...x, puesto: n + 1, correcta: !!x.correcta }));
}
// Acumulado: suma de puntos de los retos indicados; a igual puntaje, menor tiempo total.
async function rankingGeneral(env, retoIds, conCorreo) {
  if (!retoIds.length) return [];
  const marcas = retoIds.map(() => '?').join(',');
  const r = await env.DB.prepare(
    `SELECT i.usuario_id, u.nombre${conCorreo ? ', u.email' : ''}, SUM(${PUNTOS_SQL}) AS puntos, SUM(i.tiempo_ms) AS tiempo_ms,
            COUNT(*) AS retos, SUM(CASE WHEN i.opcion = r.correcta THEN 1 ELSE 0 END) AS correctas
     FROM coliseo_intentos i JOIN usuarios u ON u.id = i.usuario_id JOIN coliseo_retos r ON r.id = i.reto_id
     WHERE i.respondido_ms IS NOT NULL AND i.reto_id IN (${marcas})
     GROUP BY i.usuario_id ORDER BY puntos DESC, tiempo_ms ASC`
  ).bind(...retoIds).all();
  return (r.results || []).map((x, n) => ({ ...x, puesto: n + 1 }));
}
const filaPublica = (x, yo) => ({ puesto: x.puesto, nombre: x.nombre, puntos: x.puntos, tiempo_ms: x.tiempo_ms,
  correcta: x.correcta, correctas: x.correctas, retos: x.retos, yo: x.usuario_id === yo });

async function coliseoEstado(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return SIN_SESION();
  const ahora = Date.now();
  const [retos, mios] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM coliseo_retos ORDER BY numero'),
    env.DB.prepare('SELECT reto_id, inicio_ms, respondido_ms, tiempo_ms, opcion FROM coliseo_intentos WHERE usuario_id = ?').bind(s.usuario_id),
  ]);
  const intentos = Object.fromEntries((mios.results || []).map((i) => [i.reto_id, i]));
  const lista = [], cerrados = [];
  for (const r of retos.results || []) {
    const estado = estadoReto(r, ahora), i = intentos[r.id];
    const item = { id: r.id, numero: r.numero, titulo: r.titulo, temporada: temporadaDe(r), abre_ms: r.abre_ms, cierra_ms: r.cierra_ms, estado,
      intento: !i ? 'sin_iniciar' : i.respondido_ms ? 'respondido' : 'en_curso', tiempo_ms: i ? i.tiempo_ms : null };
    if (estado === 'cerrado' && r.publicado) {
      cerrados.push(r.id);
      const ranking = await rankingReto(env, r.id);
      const mia = ranking.find((x) => x.usuario_id === s.usuario_id);
      const ops = opcionesDe(r);
      item.resultado = {
        participantes: ranking.length,
        puesto: mia ? mia.puesto : null,
        puntos: mia ? mia.puntos : 0,
        bono_llegada: mia ? mia.bono_llegada : 0,
        correcta: mia ? mia.correcta : null,
        tu_respuesta: mia ? ops[mia.opcion] : null,
        respuesta_correcta: ops[r.correcta],
        pregunta: r.pregunta,
      };
    }
    lista.push(item);
  }
  const general = await rankingGeneral(env, cerrados);
  const yo = general.find((x) => x.usuario_id === s.usuario_id);
  // Acumulado de cada mes: solo con los retos de ese mes que ya cerraron
  const temporadas = [];
  for (const t of porTemporada(retos.results || [])) {
    const ids = t.lista.filter((r) => r.publicado && estadoReto(r, ahora) === 'cerrado').map((r) => r.id);
    const g = await rankingGeneral(env, ids);
    const mia = g.find((x) => x.usuario_id === s.usuario_id);
    temporadas.push({ nombre: t.nombre, retos: t.lista.length, retos_cerrados: ids.length,
      terminada: t.lista.every((r) => estadoReto(r, ahora) === 'cerrado'),
      participantes: g.length, puesto: mia ? mia.puesto : null, puntos: mia ? mia.puntos : 0 });
  }
  return json({ ok: true, ahora_ms: ahora, retos: lista, temporadas,
    general: { participantes: general.length, puesto: yo ? yo.puesto : null, puntos: yo ? yo.puntos : 0, retos_cerrados: cerrados.length } });
}

async function retoPorId(env, id) {
  const n = idValido(id);
  return n ? env.DB.prepare('SELECT * FROM coliseo_retos WHERE id = ?').bind(n).first() : null;
}
const RETO_NO_DISPONIBLE = () => json({ ok: false, error: 'reto_no_disponible', mensaje: 'Este reto no está abierto en este momento.' }, 409);

async function coliseoIniciar(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return SIN_SESION();
  const r = await retoPorId(env, body.reto_id);
  const ahora = Date.now();
  if (!r || estadoReto(r, ahora) !== 'abierto') return RETO_NO_DISPONIBLE();
  const ops = opcionesDe(r);
  let i = await env.DB.prepare('SELECT * FROM coliseo_intentos WHERE reto_id = ? AND usuario_id = ?').bind(r.id, s.usuario_id).first();
  if (i && i.respondido_ms) return json({ ok: false, error: 'ya_respondiste', mensaje: 'Ya respondiste este reto. Los resultados se revelan cuando cierre.' }, 409);
  if (!i) {
    // Orden de opciones al azar para cada persona (que no sirva decir "es la B").
    const orden = ops.map((_, n) => n);
    const azar = new Uint32Array(orden.length);
    crypto.getRandomValues(azar);
    for (let n = orden.length - 1; n > 0; n--) { const j = azar[n] % (n + 1); [orden[n], orden[j]] = [orden[j], orden[n]]; }
    await env.DB.prepare(
      'INSERT OR IGNORE INTO coliseo_intentos (reto_id, usuario_id, orden, inicio_ms) VALUES (?, ?, ?, ?)'
    ).bind(r.id, s.usuario_id, JSON.stringify(orden), ahora + COLISEO.CUENTA_MS).run();
    i = await env.DB.prepare('SELECT * FROM coliseo_intentos WHERE reto_id = ? AND usuario_id = ?').bind(r.id, s.usuario_id).first();
  }
  let orden;
  try { orden = JSON.parse(i.orden); } catch { orden = ops.map((_, n) => n); }
  return json({ ok: true, ahora_ms: ahora, inicio_ms: i.inicio_ms, cierra_ms: r.cierra_ms,
    reto: { id: r.id, numero: r.numero, titulo: r.titulo, pregunta: r.pregunta, opciones: orden.map((n) => ({ id: n, texto: ops[n] })) },
    herramientas: (() => { try { return JSON.parse(i.herramientas || '[]'); } catch { return []; } })() });
}

async function coliseoResponder(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return SIN_SESION();
  const r = await retoPorId(env, body.reto_id);
  const ahora = Date.now();
  if (!r || !r.publicado || ahora < r.abre_ms || ahora > r.cierra_ms + COLISEO.GRACIA_MS) return RETO_NO_DISPONIBLE();
  const i = await env.DB.prepare('SELECT * FROM coliseo_intentos WHERE reto_id = ? AND usuario_id = ?').bind(r.id, s.usuario_id).first();
  if (!i) return json({ ok: false, error: 'sin_iniciar', mensaje: 'Primero inicia el reto.' }, 409);
  if (i.respondido_ms) return json({ ok: false, error: 'ya_respondiste', mensaje: 'Ya respondiste este reto.' }, 409);
  const opcion = Number(body.opcion);
  if (!Number.isInteger(opcion) || opcion < 0 || opcion >= opcionesDe(r).length) return json({ ok: false, error: 'opcion_invalida', mensaje: 'Elige una de las opciones.' }, 400);
  const tiempo = Math.max(0, ahora - i.inicio_ms);
  const u = await env.DB.prepare(
    'UPDATE coliseo_intentos SET opcion = ?, respondido_ms = ?, tiempo_ms = ? WHERE id = ? AND respondido_ms IS NULL'
  ).bind(opcion, ahora, tiempo, i.id).run();
  if (!u.meta.changes) return json({ ok: false, error: 'ya_respondiste', mensaje: 'Ya respondiste este reto.' }, 409);
  return json({ ok: true, tiempo_ms: tiempo, cierra_ms: r.cierra_ms });
}

// Registra qué herramientas abrió la persona durante el reto (solo para análisis del equipo).
async function coliseoHerramienta(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return SIN_SESION();
  if (!HERRAMIENTAS_COLISEO.includes(body.herramienta)) return json({ ok: false, error: 'herramienta_invalida' }, 400);
  const id = idValido(body.reto_id);
  const i = id && await env.DB.prepare('SELECT id, herramientas FROM coliseo_intentos WHERE reto_id = ? AND usuario_id = ? AND respondido_ms IS NULL').bind(id, s.usuario_id).first();
  if (!i) return json({ ok: true });
  let lista;
  try { lista = JSON.parse(i.herramientas || '[]'); } catch { lista = []; }
  if (!lista.includes(body.herramienta)) {
    lista.push(body.herramienta);
    await env.DB.prepare('UPDATE coliseo_intentos SET herramientas = ? WHERE id = ?').bind(JSON.stringify(lista), i.id).run();
  }
  return json({ ok: true });
}

// Tabla de posiciones para los participantes: solo de retos cerrados (o el acumulado de los cerrados,
// de un mes si llega "temporada").
async function coliseoTabla(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return SIN_SESION();
  const ahora = Date.now();
  let filas;
  if (body.reto_id) {
    const r = await retoPorId(env, body.reto_id);
    if (!r || estadoReto(r, ahora) !== 'cerrado') return json({ ok: false, error: 'reto_abierto', mensaje: 'La tabla se revela cuando el reto cierre.' }, 409);
    filas = await rankingReto(env, r.id);
  } else {
    const temporada = limpiarLargo(body.temporada || '', 1, 30);
    const c = temporada
      ? await env.DB.prepare('SELECT id FROM coliseo_retos WHERE publicado = 1 AND cierra_ms < ? AND temporada = ?').bind(ahora, temporada).all()
      : await env.DB.prepare('SELECT id FROM coliseo_retos WHERE publicado = 1 AND cierra_ms < ?').bind(ahora).all();
    filas = await rankingGeneral(env, (c.results || []).map((x) => x.id));
  }
  const top = filas.slice(0, COLISEO.TOP_TABLA).map((x) => filaPublica(x, s.usuario_id));
  const mia = filas.find((x) => x.usuario_id === s.usuario_id);
  return json({ ok: true, total: filas.length, filas: top, mia: mia && mia.puesto > COLISEO.TOP_TABLA ? filaPublica(mia, s.usuario_id) : null });
}

async function adminColiseo(env, body) {
  const ahora = Date.now();
  const retos = (await env.DB.prepare(
    `SELECT r.*, (SELECT COUNT(*) FROM coliseo_intentos i WHERE i.reto_id = r.id) AS iniciados,
            (SELECT COUNT(*) FROM coliseo_intentos i WHERE i.reto_id = r.id AND i.respondido_ms IS NOT NULL) AS respondidos
     FROM coliseo_retos r ORDER BY r.numero`).all()).results || [];
  const lista = retos.map((r) => ({ ...r, temporada: temporadaDe(r), opciones: opcionesDe(r), estado: estadoReto(r, ahora) }));
  // Por defecto: el reto abierto; si no hay, el último que ya abrió; si no, el primero.
  let sel = lista.find((r) => r.id === idValido(body.reto_id))
    || lista.find((r) => r.estado === 'abierto')
    || [...lista].reverse().find((r) => r.abre_ms <= ahora) || lista[0] || null;
  let ranking = [], pendientes = [], distribucion = [];
  if (sel) {
    ranking = (await rankingReto(env, sel.id, true)).map((x) => {
      let h; try { h = JSON.parse(x.herramientas || '[]'); } catch { h = []; }
      return { ...x, herramientas: h, respuesta: sel.opciones[x.opcion] };
    });
    pendientes = (await env.DB.prepare(
      `SELECT i.usuario_id, u.nombre, u.email, i.inicio_ms FROM coliseo_intentos i JOIN usuarios u ON u.id = i.usuario_id
       WHERE i.reto_id = ? AND i.respondido_ms IS NULL ORDER BY i.inicio_ms`).bind(sel.id).all()).results || [];
    distribucion = sel.opciones.map((texto, n) => ({ texto, correcta: n === sel.correcta, n: ranking.filter((x) => x.opcion === n).length }));
  }
  const conRespuestas = lista.filter((r) => r.respondidos > 0).map((r) => r.id);
  const general = await rankingGeneral(env, conRespuestas, true);
  // Puntos de cada persona en cada reto, para la tabla acumulada
  const detalle = conRespuestas.length ? ((await env.DB.prepare(
    `SELECT i.usuario_id, i.reto_id, ${PUNTOS_SQL} AS puntos FROM coliseo_intentos i JOIN coliseo_retos r ON r.id = i.reto_id
     WHERE i.respondido_ms IS NOT NULL`).all()).results || []) : [];
  const porUsuario = {};
  detalle.forEach((d) => { (porUsuario[d.usuario_id] = porUsuario[d.usuario_id] || {})[d.reto_id] = d.puntos; });
  // Acumulado por mes (provisional: incluye el reto abierto si ya tiene respuestas)
  const generales = [];
  for (const t of porTemporada(lista)) {
    const ids = t.lista.filter((r) => r.respondidos > 0).map((r) => r.id);
    const g = await rankingGeneral(env, ids, true);
    generales.push({ temporada: t.nombre, retos: t.lista.map((r) => r.id),
      filas: g.map((x) => ({ ...x, por_reto: porUsuario[x.usuario_id] || {} })) });
  }
  return json({ ok: true, ahora_ms: ahora, retos: lista, seleccionado: sel ? sel.id : null, ranking, pendientes, distribucion,
    general: general.map((g) => ({ ...g, por_reto: porUsuario[g.usuario_id] || {} })), generales });
}

// Borra intentos (para limpiar pruebas o casos puntuales). Solo toca coliseo_intentos: la cuenta de la persona sigue existiendo.
// reto_id: borra solo en ese reto; todos: true borra a esas personas en todos los retos.
async function adminColiseoBorrar(env, body) {
  const ids = Array.isArray(body.usuario_ids) ? [...new Set(body.usuario_ids.map(idValido).filter(Boolean))] : [];
  if (!ids.length || ids.length > 500) return json({ ok: false, error: 'seleccion_invalida', mensaje: 'Elige al menos una persona.' }, 400);
  const marcas = ids.map(() => '?').join(',');
  let r;
  if (body.todos === true) {
    r = await env.DB.prepare(`DELETE FROM coliseo_intentos WHERE usuario_id IN (${marcas})`).bind(...ids).run();
  } else {
    const reto = idValido(body.reto_id);
    if (!reto) return json({ ok: false, error: 'reto_invalido', mensaje: 'Elige el reto.' }, 400);
    r = await env.DB.prepare(`DELETE FROM coliseo_intentos WHERE reto_id = ? AND usuario_id IN (${marcas})`).bind(reto, ...ids).run();
  }
  return json({ ok: true, borrados: r.meta.changes || 0 });
}

// Fecha y hora de Colombia "AAAA-MM-DDTHH:MM" -> milisegundos UTC
function fechaColombia(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const ms = Date.parse(v + ':00-05:00');
  return Number.isFinite(ms) ? ms : null;
}

async function adminColiseoGuardar(env, body) {
  const titulo = limpiarLargo(body.titulo, 2, 60);
  const pregunta = limpiarLargo(body.pregunta || '', 0, 600);
  const ops = Array.isArray(body.opciones) ? body.opciones.map((o) => limpiarLargo(o, 1, 120)) : [];
  const publicado = body.publicado === true;
  const abre = fechaColombia(body.abre), cierra = fechaColombia(body.cierra);
  const correcta = Number(body.correcta);
  const temporada = limpiarLargo(body.temporada || '', 2, 30);   // mes al que suma el reto
  if (!titulo) return json({ ok: false, error: 'reto_invalido', mensaje: 'Escribe el título del reto.' }, 400);
  if (!abre || !cierra || cierra <= abre) return json({ ok: false, error: 'reto_invalido', mensaje: 'Revisa las fechas: el cierre debe ser después de la apertura.' }, 400);
  if (publicado) {
    if (!pregunta || pregunta.length < 5) return json({ ok: false, error: 'reto_invalido', mensaje: 'Escribe la pregunta antes de publicar.' }, 400);
    if (ops.length < 2 || ops.length > 6 || ops.some((o) => !o)) return json({ ok: false, error: 'reto_invalido', mensaje: 'Escribe entre 2 y 6 opciones, sin dejar ninguna vacía.' }, 400);
    if (!Number.isInteger(correcta) || correcta < 0 || correcta >= ops.length) return json({ ok: false, error: 'reto_invalido', mensaje: 'Marca cuál es la respuesta correcta.' }, 400);
  }
  const opciones = JSON.stringify(ops.filter((o) => o !== null));
  const id = idValido(body.id);
  if (id) {
    const actual = await env.DB.prepare('SELECT r.opciones, (SELECT COUNT(*) FROM coliseo_intentos i WHERE i.reto_id = r.id) AS n FROM coliseo_retos r WHERE r.id = ?').bind(id).first();
    if (!actual) return json({ ok: false, error: 'reto_no_existe', mensaje: 'No encontramos ese reto.' }, 404);
    if (actual.n > 0 && opcionesDe(actual).length !== JSON.parse(opciones).length) {
      return json({ ok: false, error: 'reto_con_respuestas', mensaje: 'Este reto ya tiene participantes: puedes corregir textos y la respuesta correcta, pero no cambiar cuántas opciones hay.' }, 409);
    }
    await env.DB.prepare(
      'UPDATE coliseo_retos SET titulo = ?, pregunta = ?, opciones = ?, correcta = ?, abre_ms = ?, cierra_ms = ?, publicado = ?, temporada = COALESCE(?, temporada) WHERE id = ?'
    ).bind(titulo, pregunta, opciones, Number.isInteger(correcta) ? correcta : 0, abre, cierra, publicado ? 1 : 0, temporada, id).run();
    return json({ ok: true, id });
  }
  const max = await env.DB.prepare('SELECT COALESCE(MAX(numero), 0) AS n, (SELECT temporada FROM coliseo_retos ORDER BY numero DESC LIMIT 1) AS t FROM coliseo_retos').first();
  const ins = await env.DB.prepare(
    'INSERT INTO coliseo_retos (numero, titulo, pregunta, opciones, correcta, abre_ms, cierra_ms, publicado, temporada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(max.n + 1, titulo, pregunta, opciones, Number.isInteger(correcta) ? correcta : 0, abre, cierra, publicado ? 1 : 0, temporada || max.t || 'Diciembre').run();
  return json({ ok: true, id: ins.meta.last_row_id });
}

// ---------- Premios de fin de año (evento interno del equipo) ----------
// Participantes y categorías viven aquí (no en la base): la base solo guarda el estado del evento,
// quién entró, quién es quién y los votos. Fotos: Recursos/Premios/<foto> (si no está, se ven las iniciales). corto = el nombre con que se guardó la foto.
// solo: null = todos; 'h' = solo hombres; 'm' = solo mujeres; 'golden' = quienes llevan menos de un año.
const PREMIOS_CLAVE = 'Cemex1234';
const PREMIOS_PARTICIPANTES = [
  { id: 1, nombre: 'Sebastian Iregui Galeano', corto: 'Sebas I', foto: 'SebasI.jpeg', g: 'h' },
  { id: 2, nombre: 'Lina Jiseth Forero Trujillo', corto: 'Lina', foto: 'Lina.jpeg', g: 'm' },
  { id: 3, nombre: 'Jhonathan Steven Fuentes Santacruz', corto: 'Jhonatan', foto: 'Jhonatan.jpeg', g: 'h' },
  { id: 4, nombre: 'Leidy Alejandra Cuellar', corto: 'Aleja', foto: 'Aleja.png', g: 'm' },
  { id: 5, nombre: 'Gina Milena Lara Rubiano', corto: 'Gina', foto: 'Gina.jpeg', g: 'm' },
  { id: 6, nombre: 'Tania Daniela Rincon Rozo', corto: 'Tania', foto: 'Tania.jpeg', g: 'm' },
  { id: 7, nombre: 'Mateo Rojas Ortiz', corto: 'Mateo', foto: 'Mateo.jpeg', g: 'h', golden: true },
  { id: 8, nombre: 'Alexandra Villate Zambrano', corto: 'Alexa', foto: 'Alexa.jpeg', g: 'm', golden: true },
  { id: 9, nombre: 'Juliana Iguaran Varela', corto: 'Juliana', foto: 'Juliana.jpeg', g: 'm', golden: true },
  { id: 10, nombre: 'Nicolas Ramirez Rivera', corto: 'Nicolas', foto: 'Nicolas.png', g: 'h', golden: true },
  { id: 11, nombre: 'Oscar Andres Sepulveda Diaz', corto: 'Oscar', foto: 'Oscar.jpeg', g: 'h', golden: true },
  { id: 12, nombre: 'Cristian Andres Rojas Bravo', corto: 'Cristian', foto: 'Cristian.png', g: 'h', golden: true },
  { id: 13, nombre: 'Santiago Andres Ortiz Pieschacon', corto: 'Santi O', foto: 'SantiO.jpeg', g: 'h' },
  { id: 14, nombre: 'Juan Sebastian Perdomo Becerra', corto: 'Sebas P', foto: 'SebasP.jpeg', g: 'h' },
  { id: 15, nombre: 'Omar Santiago Luque Barrera', corto: 'Santi L', foto: 'SantiL.jpeg', g: 'h' },
  { id: 16, nombre: 'Pedro Antonio Chacon Claro', corto: 'Pedro', foto: 'Pedro.jpeg', g: 'h' },
  { id: 17, nombre: 'Santiago Rebolledo Laverde', corto: 'Santi R', foto: 'SantiR.jpeg', g: 'h', golden: true },
  { id: 18, nombre: 'Eduardo Rico Duarte', corto: 'Eduardo', foto: 'Eduardo.jpeg', g: 'h', golden: true },
  { id: 19, nombre: 'Isabella Fernandez Gonzalez', corto: 'Isa', foto: 'Isa.jpeg', g: 'm', golden: true },
];
const PREMIOS_CATEGORIAS = [
  { id: 1, titulo: 'Premio al más "jijiji jajaja"', desc: 'Para quien vive en un ji y un ja.' },
  { id: 2, titulo: 'Premio al más "5S"', desc: 'Para quien tiene los archivos nombrados con código, el escritorio está milimétricamente alineado y sufre en silencio cuando ve desorden ajeno.' },
  { id: 3, titulo: 'Premio al más "Modo Avión"', desc: 'Para él/la embajador/a de la comunicación efectiva y la flexibilidad de agenda: experto/a en confirmar cada detalle al final de la llamada y en explorar salas de reunión alternativas.' },
  { id: 4, titulo: 'Premio al más "Elon Musk"', desc: 'Para quien propone automatizar hasta el café, habla en términos futuristas y tiene ideas tan locas que nadie sabe si son genialidades o puro humo.' },
  { id: 5, titulo: 'Premio al más "Buñuelo"', desc: 'Para quien todavía pregunta dónde queda todo, se embala con los procesos básicos y comete errores de primíparo con total inocencia.' },
  { id: 6, titulo: 'Premio a "Resuelva, mi amor"', desc: 'Para quien le botan un incendio a última hora sin presupuesto ni herramientas, y aun así entrega el resultado impecable.' },
  { id: 7, titulo: 'Premio a "Radio Pasillo"', desc: 'Para quien se entera primero de los despidos, los ascensos, los romances y los cambios de área antes de que salga el comunicado oficial.' },
  { id: 8, titulo: 'Premio al más "Protagonistas de Nuestra Tele"', desc: 'Para quien hace un performance por cualquier inconveniente, arma novela por un correo y vive en la casa de los famosos.' },
  { id: 9, titulo: 'Premio al más "Don Juan"', desc: 'Para quien no pierde oportunidad de echarle los perros a medio pasillo y siempre tiene un cumplido listo.' },
  { id: 10, titulo: 'Premio al más "Sol de Invierno"', desc: 'Para quien llega tarde y se va temprano.' },
  { id: 11, titulo: 'Premio al más "Corazón de Pollo"', desc: 'Para quien se le aguan los ojos con cualquier despedida, se toma todo personal y sufre por los problemas de todo el equipo como si fueran propios.' },
  { id: 12, titulo: 'Premio a "Amiga, date cuenta"', desc: 'Para quien sigue creyendo promesas vacías y defendiendo lo indefendible.' },
  { id: 13, titulo: 'Premio a "Golden boy / girl"', desc: 'Nuestro premio revelación para quien lleve menos de un año.', solo: 'golden' },
  { id: 14, titulo: 'Premio a "Perro que no ladra pero muerde"', desc: 'Para quien parece inofensivo, pero cuando actúa no ladra, no advierte y cuando muerde arranca pedazo.' },
  { id: 15, titulo: 'Premio "Corazón de Voluntario"', desc: 'Para quien entrega el alma en cada proyecto que da visibilidad, celebra con ternura hasta el chiste más flojo de la reunión y nos enseña que el que a buen árbol se arrima, buena sombra le cobija.' },
  { id: 16, titulo: 'Premio "Ángel Guardián de la Productividad"', desc: 'Para quien vela porque nadie se quede sin oficio, delega con una dulzura que no admite un "no" y asume el mando como si llevara el peso de la operación en su corazón.' },
  { id: 17, titulo: 'Premio "El Ruiseñor del Puesto"', desc: 'Para quien le pone ritmo a las horas más largas, nos alegra el día con su repertorio infinito de canciones pegadas y nos enseña a trabajar con el corazón contento… aunque uno esté intentando concentrarse.' },
  { id: 18, titulo: 'Premio al "Luigi21"', desc: 'Para el que habla primero y piensa el otro año: suelta la embarrada exacta frente a quien no debía y nos deja a todos queriendo desaparecer mientras él se ríe.' },
  { id: 19, titulo: 'Premio al Rey de la Mezcla', desc: 'Para el hombre que lidera el parche, tiene la mejor actitud, cae bien en todas las áreas y siempre pone el ambiente.', solo: 'h' },
  { id: 20, titulo: 'Premio a la Reina de la Mezcla', desc: 'Para la mujer que se roba todas las miradas, marca la pauta del equipo y deja huella por donde pasa.', solo: 'm' },
];
const premiosElegibles = (c) => PREMIOS_PARTICIPANTES
  .filter((p) => !c.solo || (c.solo === 'golden' ? p.golden : p.g === c.solo)).map((p) => p.id);
const premiosCategoria = (id) => PREMIOS_CATEGORIAS.find((c) => c.id === id) || null;
const premiosParticipante = (id) => PREMIOS_PARTICIPANTES.find((p) => p.id === id) || null;
const PREMIOS_PUBLICO = (p) => ({ id: p.id, nombre: p.nombre, corto: p.corto, foto: p.foto });
const PREMIOS_CAT_PUBLICA = (c) => ({ id: c.id, titulo: c.titulo, desc: c.desc, elegibles: premiosElegibles(c) });

// Sesión de POLARIS + contraseña del evento. Devuelve la sesión o una respuesta de error.
async function premiosAcceso(env, body) {
  const s = await validarSesion(env, body.token);
  if (!s) return { error: SIN_SESION() };
  if (body.clave !== PREMIOS_CLAVE) return { error: json({ ok: false, error: 'clave_premios', mensaje: 'La contraseña del evento no es correcta.' }, 403) };
  return { s };
}
async function premiosEstadoBase(env) {
  return (await env.DB.prepare('SELECT categoria, fase, abierta_ms FROM premios_estado WHERE id = 1').first())
    || { categoria: 0, fase: 'espera', abierta_ms: null };
}

// Entrar escribe una vez (registra el ingreso). Consultar, cada 6 s desde cada celular, solo LEE:
// una sola ida a la base con 4 lecturas pequeñas.
async function premiosEstado(env, body, entrando) {
  const a = await premiosAcceso(env, body);
  if (a.error) return a.error;
  const ahora = Date.now(), uid = a.s.usuario_id;
  if (entrando) {
    await env.DB.prepare(
      `INSERT INTO premios_ingresos (usuario_id, primer_ms, ultimo_ms, visitas) VALUES (?, ?, ?, 1)
       ON CONFLICT(usuario_id) DO UPDATE SET ultimo_ms = excluded.ultimo_ms, visitas = visitas + 1`
    ).bind(uid, ahora, ahora).run();
  }
  const [est, mia, tomados, voto] = await env.DB.batch([
    env.DB.prepare('SELECT categoria, fase FROM premios_estado WHERE id = 1'),
    env.DB.prepare('SELECT participante_id FROM premios_ingresos WHERE usuario_id = ?').bind(uid),
    env.DB.prepare('SELECT participante_id FROM premios_ingresos WHERE participante_id IS NOT NULL'),
    env.DB.prepare(`SELECT v.candidato_id FROM premios_votos v JOIN premios_ingresos i ON i.participante_id = v.votante_id
                    WHERE i.usuario_id = ? AND v.categoria_id = (SELECT categoria FROM premios_estado WHERE id = 1)`).bind(uid),
  ]);
  const e = (est.results || [])[0] || { categoria: 0, fase: 'espera' };
  const yo = ((mia.results || [])[0] || {}).participante_id || null;
  const ocupados = new Set((tomados.results || []).map((t) => t.participante_id));
  const cat = premiosCategoria(e.categoria);
  return json({
    ok: true, yo,
    participantes: PREMIOS_PARTICIPANTES.map((p) => ({ ...PREMIOS_PUBLICO(p), tomado: ocupados.has(p.id) })),
    fase: cat ? e.fase : (e.fase === 'fin' ? 'fin' : 'espera'),
    total_categorias: PREMIOS_CATEGORIAS.length,
    categoria: cat ? { ...PREMIOS_CAT_PUBLICA(cat), numero: PREMIOS_CATEGORIAS.indexOf(cat) + 1 } : null,
    mi_voto: cat ? (((voto.results || [])[0] || {}).candidato_id || null) : null,
  });
}

async function premiosSoy(env, body) {
  const a = await premiosAcceso(env, body);
  if (a.error) return a.error;
  const p = premiosParticipante(idValido(body.participante_id));
  if (!p) return json({ ok: false, error: 'participante_invalido', mensaje: 'Elige tu nombre de la lista.' }, 400);
  const mia = await env.DB.prepare('SELECT participante_id FROM premios_ingresos WHERE usuario_id = ?').bind(a.s.usuario_id).first();
  if (mia && mia.participante_id) {
    if (mia.participante_id === p.id) return json({ ok: true, yo: p.id });
    return json({ ok: false, error: 'ya_elegiste', mensaje: 'Esta cuenta ya eligió un nombre. Si te equivocaste, pídele al organizador que lo libere.' }, 409);
  }
  const ahora = Date.now();
  try {
    await env.DB.prepare(
      `INSERT INTO premios_ingresos (usuario_id, participante_id, primer_ms, ultimo_ms, visitas) VALUES (?, ?, ?, ?, 1)
       ON CONFLICT(usuario_id) DO UPDATE SET participante_id = excluded.participante_id, ultimo_ms = excluded.ultimo_ms`
    ).bind(a.s.usuario_id, p.id, ahora, ahora).run();
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return json({ ok: false, error: 'tomado', mensaje: `Otra cuenta ya eligió a ${p.corto}. Si eres tú, avísale al organizador.` }, 409);
    throw e;
  }
  return json({ ok: true, yo: p.id });
}

async function premiosVotar(env, body) {
  const a = await premiosAcceso(env, body);
  if (a.error) return a.error;
  const mia = await env.DB.prepare('SELECT participante_id FROM premios_ingresos WHERE usuario_id = ?').bind(a.s.usuario_id).first();
  const yo = mia && mia.participante_id;
  if (!yo) return json({ ok: false, error: 'sin_nombre', mensaje: 'Primero elige quién eres.' }, 409);
  const e = await premiosEstadoBase(env);
  const cat = premiosCategoria(idValido(body.categoria_id));
  if (!cat || e.fase !== 'votando' || e.categoria !== cat.id) return json({ ok: false, error: 'votacion_cerrada', mensaje: 'La votación de esta categoría ya se cerró.' }, 409);
  const cand = idValido(body.candidato_id);
  if (!cand || !premiosElegibles(cat).includes(cand)) return json({ ok: false, error: 'candidato_invalido', mensaje: 'Esa persona no participa en esta categoría.' }, 400);
  if (cand === yo) return json({ ok: false, error: 'autovoto', mensaje: 'Nada de votar por uno mismo.' }, 400);
  try {
    const ahora = Date.now();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO premios_votos (categoria_id, votante_id, candidato_id, creado_ms) VALUES (?, ?, ?, ?)').bind(cat.id, yo, cand, ahora),
      env.DB.prepare('UPDATE premios_ingresos SET ultimo_ms = ? WHERE usuario_id = ?').bind(ahora, a.s.usuario_id),
    ]);
  } catch (err) {
    if (String(err.message).includes('UNIQUE') || String(err.message).includes('PRIMARY')) return json({ ok: false, error: 'ya_votaste', mensaje: 'Ya votaste en esta categoría.' }, 409);
    throw err;
  }
  return json({ ok: true });
}

// ---- Admin ----
async function adminPremios(env) {
  const ahora = Date.now();
  const [est, ingresos, votos, desempates] = await env.DB.batch([
    env.DB.prepare('SELECT categoria, fase, abierta_ms FROM premios_estado WHERE id = 1'),
    env.DB.prepare(`SELECT i.usuario_id, i.participante_id, i.primer_ms, i.ultimo_ms, i.visitas, u.nombre, u.email
                    FROM premios_ingresos i JOIN usuarios u ON u.id = i.usuario_id ORDER BY i.primer_ms`),
    env.DB.prepare('SELECT categoria_id, votante_id, candidato_id, creado_ms FROM premios_votos'),
    env.DB.prepare('SELECT categoria_id, ganador_id, reto FROM premios_desempates'),
  ]);
  const e = (est.results || [])[0] || { categoria: 0, fase: 'espera', abierta_ms: null };
  const filas = ingresos.results || [], vs = votos.results || [];
  const des = Object.fromEntries((desempates.results || []).map((d) => [d.categoria_id, d]));
  const porPart = new Map(filas.filter((f) => f.participante_id).map((f) => [f.participante_id, f]));
  const participantes = PREMIOS_PARTICIPANTES.map((p) => {
    const f = porPart.get(p.id);
    return { ...PREMIOS_PUBLICO(p), g: p.g, golden: !!p.golden,
      cuenta: f ? { nombre: f.nombre, email: f.email } : null,
      primer_ms: f ? f.primer_ms : null, ultimo_ms: f ? f.ultimo_ms : null, visitas: f ? f.visitas : 0,
      votos_emitidos: vs.filter((v) => v.votante_id === p.id).length };
  });
  const sinNombre = filas.filter((f) => !f.participante_id).map((f) => ({ nombre: f.nombre, email: f.email,
    primer_ms: f.primer_ms, ultimo_ms: f.ultimo_ms }));
  const categorias = PREMIOS_CATEGORIAS.map((c, i) => {
    const propios = vs.filter((v) => v.categoria_id === c.id);
    const conteo = {};
    propios.forEach((v) => { conteo[v.candidato_id] = (conteo[v.candidato_id] || 0) + 1; });
    const ranking = Object.entries(conteo).map(([id, n]) => ({ id: Number(id), votos: n })).sort((a, b) => b.votos - a.votos || a.id - b.id);
    const estado = e.categoria === c.id ? (e.fase === 'votando' ? 'abierta' : 'cerrada') : (propios.length ? 'cerrada' : 'pendiente');
    return { ...PREMIOS_CAT_PUBLICA(c), numero: i + 1, solo: c.solo || null, estado, votos: propios.length,
      votantes: propios.map((v) => v.votante_id), ranking, desempate: des[c.id] || null };
  });
  return json({ ok: true, ahora_ms: ahora,
    estado: { categoria: e.categoria, fase: e.fase, abierta_ms: e.abierta_ms },
    participantes, sin_nombre: sinNombre, categorias });
}

// accion: abrir (categoria_id) | cerrar | fin | espera
async function adminPremiosControl(env, body) {
  const ahora = Date.now();
  const e = await premiosEstadoBase(env);
  const fijar = (categoria, fase, abierta) => env.DB.prepare(
    `INSERT INTO premios_estado (id, categoria, fase, abierta_ms) VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET categoria = excluded.categoria, fase = excluded.fase, abierta_ms = excluded.abierta_ms`
  ).bind(categoria, fase, abierta).run();
  switch (body.accion) {
    case 'abrir': {
      const c = premiosCategoria(idValido(body.categoria_id));
      if (!c) return json({ ok: false, error: 'categoria_invalida', mensaje: 'Elige una categoría.' }, 400);
      await fijar(c.id, 'votando', ahora);
      break;
    }
    case 'cerrar':
      if (!e.categoria) return json({ ok: false, error: 'sin_categoria', mensaje: 'No hay ninguna categoría abierta.' }, 409);
      await fijar(e.categoria, 'cerrada', e.abierta_ms);
      break;
    case 'fin': await fijar(e.categoria, 'fin', e.abierta_ms); break;
    case 'espera': await fijar(0, 'espera', null); break;
    default: return json({ ok: false, error: 'accion_invalida' }, 400);
  }
  return json({ ok: true });
}

async function adminPremiosDesempate(env, body) {
  const c = premiosCategoria(idValido(body.categoria_id));
  if (!c) return json({ ok: false, error: 'categoria_invalida', mensaje: 'Elige una categoría.' }, 400);
  if (body.quitar === true) {
    await env.DB.prepare('DELETE FROM premios_desempates WHERE categoria_id = ?').bind(c.id).run();
    return json({ ok: true });
  }
  const g = idValido(body.ganador_id);
  if (!g || !premiosElegibles(c).includes(g)) return json({ ok: false, error: 'ganador_invalido', mensaje: 'Elige al ganador del desempate.' }, 400);
  await env.DB.prepare(
    `INSERT INTO premios_desempates (categoria_id, ganador_id, reto, creado_ms) VALUES (?, ?, ?, ?)
     ON CONFLICT(categoria_id) DO UPDATE SET ganador_id = excluded.ganador_id, reto = excluded.reto, creado_ms = excluded.creado_ms`
  ).bind(c.id, g, limpiarLargo(body.reto || '', 0, 120) || null, Date.now()).run();
  return json({ ok: true });
}

// que: votos (votos + desempates + estado) | todo (además ingresos y nombres elegidos) | liberar (participante_id)
async function adminPremiosBorrar(env, body) {
  const reinicio = env.DB.prepare(`INSERT INTO premios_estado (id, categoria, fase, abierta_ms) VALUES (1, 0, 'espera', NULL)
    ON CONFLICT(id) DO UPDATE SET categoria = 0, fase = 'espera', abierta_ms = NULL`);
  if (body.que === 'votos') {
    await env.DB.batch([env.DB.prepare('DELETE FROM premios_votos'), env.DB.prepare('DELETE FROM premios_desempates'), reinicio]);
  } else if (body.que === 'todo') {
    await env.DB.batch([env.DB.prepare('DELETE FROM premios_votos'), env.DB.prepare('DELETE FROM premios_desempates'),
      env.DB.prepare('DELETE FROM premios_ingresos'), reinicio]);
  } else if (body.que === 'liberar') {
    const p = premiosParticipante(idValido(body.participante_id));
    if (!p) return json({ ok: false, error: 'participante_invalido' }, 400);
    await env.DB.prepare('UPDATE premios_ingresos SET participante_id = NULL WHERE participante_id = ?').bind(p.id).run();
  } else return json({ ok: false, error: 'accion_invalida' }, 400);
  return json({ ok: true });
}

// ---------- Ayudas ----------
async function crearSesion(env, usuarioId, tipo, ua) {
  const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sesiones (token, usuario_id, expira_en) VALUES (?, ?, datetime('now', ?))")
      .bind(token, usuarioId, `+${DIAS_SESION} days`),
    env.DB.prepare('INSERT INTO accesos (usuario_id, tipo, user_agent) VALUES (?, ?, ?)').bind(usuarioId, tipo, ua),
  ]);
  return token;
}

async function validarSesion(env, token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  return env.DB.prepare(
    `SELECT s.token, s.usuario_id, u.nombre, u.email,
            (s.ultima_actividad < datetime('now', ?)) AS inactivo
     FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.token = ? AND s.expira_en > datetime('now')`
  ).bind(`-${MIN_REGRESO} minutes`, token).first();
}

function limpiarEmail(v) {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  // Solo correos corporativos: @cemex.com o @ext.cemex.com (externos/contratistas)
  return e.length <= 120 && /^[a-z0-9._%+-]+@(ext\.)?cemex\.com$/.test(e) ? e : null;
}
function limpiarNombre(v) {
  if (typeof v !== 'string') return null;
  const n = v.trim().replace(/\s+/g, ' ');
  return n.length >= 2 && n.length <= 80 ? n : null;
}
function limpiarTexto(v, max) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t && t.length <= max ? t : null;
}
