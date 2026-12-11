/**
 * @file schnee.js
 * @brief Schneefall mit Luftströmung für LG webOS TV, steuerbar mit der Magic Remote.
 *
 * @details
 * Die App besteht aus drei Teilen, die in jedem Bild (Frame) nacheinander laufen:
 *
 * 1. **Luftströmung:** ein grobes Gitter (eine Zelle = #CS Pixel), auf dem ein
 *    vereinfachtes „Stable Fluids“-Verfahren nach Jos Stam läuft:
 *    advect() → confine() → project() → decay().
 *    Bewegungen des Zeigers geben über stir() Kraft in dieses Feld.
 * 2. **Flocken:** jede Flocke folgt mit Trägheit der Summe aus Grundwind
 *    (ambientWind()), Strömungsfeld (sample()) und leichtem Taumeln.
 * 3. **Schneedecke:** ein Höhenprofil aus Säulen (#COL Pixel breit). Landende
 *    Flocken erhöhen es, starke Wirbel am Boden tragen es wieder ab.
 *
 * Einheiten: Positionen in CSS-Pixeln, Geschwindigkeiten in Pixeln pro Frame.
 *
 * Kompatibilität: Der Code verzichtet auf Pointer Events, optionales Chaining
 * und ähnliche neuere Sprachmittel, damit er auch auf älteren webOS-Versionen
 * (webOS 3.x mit Chromium 38, Modelljahr 2016/17) läuft: nur ES5
 * (var statt let/const), kein Path2D, kein Object.assign, kein TypedArray.fill.
 */
(function () {
  'use strict';

  /* =====================================================================
   * Grundeinstellungen
   * ===================================================================== */

  /** @brief Zeichenfläche (Vollbild-Canvas). */
  var cv = document.getElementById('c');
  /** @brief 2D-Kontext der Zeichenfläche. */
  var ctx = cv.getContext('2d');
  /** @brief true, wenn das System „Bewegung reduzieren“ wünscht. */
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** @brief Zeitfaktor der Simulation; bei reduzierter Bewegung halb so schnell. */
  var SPEED = reduce ? 0.5 : 1;
  /**
   * @brief true auf einem LG-Fernseher (webOS). Dort läuft die App in
   * Sparfassung: halbe Zeichenauflösung, gröberes Strömungsgitter, weniger
   * Flocken, mehr Flocken als Quadrat statt Kreis.
   */
  var TV = /Web0S|webOS/i.test(navigator.userAgent);
  /** @brief Zeitfaktor des aktuellen Frames: SPEED × (Framedauer / 16,7 ms), siehe tick(). */
  var sp = SPEED;

  /** @brief Breite einer Säule der Schneedecke in Pixeln. */
  var COL = 4;
  /** @brief Stärkestufen als Vielfaches der Grundmenge an Flocken. */
  var LEVELS = [1, 2, 4, 8, 16, 32];
  /** @brief Obergrenze der Flockenzahl, unabhängig von Stufe und Bildgröße. */
  var MAX_FLAKES = TV ? 4000 : 15000;

  var W, H, dpr;                       // Bildgröße in CSS-Pixeln, Pixeldichte
  var flakes = [];                     // alle Flocken, siehe make()
  var ground = new Float32Array(0);    // Höhe der Schneedecke je Säule in Pixeln
  var cols = 0;                        // Anzahl Säulen
  var level = 0;                       // Index in LEVELS
  var intensity = 1;                   // aktueller Mengenfaktor

  /* =====================================================================
   * Luftströmung
   * ===================================================================== */

  /** @brief Kantenlänge einer Gitterzelle der Strömung in Pixeln. */
  var CS = TV ? 30 : 20;

  // Gittergröße inkl. je einer Randzelle außerhalb des Bildes, und die Felder:
  // u/v = Geschwindigkeit, u0/v0 = Puffer für advect(), pr = Druck,
  // dv = Divergenz, cu = Wirbelstärke (Curl)
  var GW = 0, GH = 0, u, v, u0, v0, pr, dv, cu;

  /**
   * @brief Index einer Gitterzelle im eindimensionalen Feld.
   * @param i Spalte (0 … GW-1)
   * @param j Zeile (0 … GH-1)
   * @return Index in u, v usw.
   */
  function IX(i, j) {
    return i + j * GW;
  }

  /**
   * @brief Legt die Strömungsfelder passend zur Bildgröße an.
   * @details Bleibt die Gittergröße gleich, passiert nichts. Sonst wird das
   * Feld neu und damit windstill angelegt.
   */
  function initGrid() {
    var nw = Math.ceil(W / CS) + 2, nh = Math.ceil(H / CS) + 2;
    if (nw === GW && nh === GH) return;
    GW = nw; GH = nh;
    var n = GW * GH;
    u = new Float32Array(n); v = new Float32Array(n);
    u0 = new Float32Array(n); v0 = new Float32Array(n);
    pr = new Float32Array(n); dv = new Float32Array(n); cu = new Float32Array(n);
  }

  /**
   * @brief Liest ein Feld an einer beliebigen Pixelposition aus.
   * @details Bilineare Interpolation zwischen den vier umgebenden Zellmitten.
   * Positionen außerhalb des Gitters werden auf den Rand begrenzt.
   * @param f Feld (z. B. u oder v)
   * @param x x-Position in Pixeln
   * @param y y-Position in Pixeln
   * @return Interpolierter Wert
   */
  function sample(f, x, y) {
    var gx = x / CS + 0.5, gy = y / CS + 0.5;
    if (gx < 0) gx = 0; else if (gx > GW - 1.001) gx = GW - 1.001;
    if (gy < 0) gy = 0; else if (gy > GH - 1.001) gy = GH - 1.001;
    var i = gx | 0, j = gy | 0, sx = gx - i, sy = gy - j, k = i + j * GW;
    return (f[k] * (1 - sx) + f[k + 1] * sx) * (1 - sy)
         + (f[k + GW] * (1 - sx) + f[k + GW + 1] * sx) * sy;
  }

  /**
   * @brief Setzt die Randzellen des Strömungsfelds.
   * @details Seitlich und oben ist der Rand offen (Werte der Nachbarzelle).
   * Am Boden wird die senkrechte Geschwindigkeit gespiegelt, die Luft prallt ab.
   */
  function boundary() {
    for (var i = 0; i < GW; i++) {
      u[IX(i, 0)] = u[IX(i, 1)];            v[IX(i, 0)] = v[IX(i, 1)];
      u[IX(i, GH - 1)] = u[IX(i, GH - 2)];  v[IX(i, GH - 1)] = -v[IX(i, GH - 2)];
    }
    for (var j = 0; j < GH; j++) {
      u[IX(0, j)] = u[IX(1, j)];            v[IX(0, j)] = v[IX(1, j)];
      u[IX(GW - 1, j)] = u[IX(GW - 2, j)];  v[IX(GW - 1, j)] = v[IX(GW - 2, j)];
    }
  }

  /**
   * @brief Transportiert die Strömung mit sich selbst (semi-Lagrange).
   * @details Für jede Zelle wird zurückverfolgt, woher die Luft in diesem
   * Frame kam, und der Wert von dort übernommen. Dadurch wandern Wirbel weiter,
   * statt an Ort und Stelle zu bleiben. Das Verfahren ist bedingungslos stabil.
   */
  function advect() {
    for (var j = 1; j < GH - 1; j++) for (var i = 1; i < GW - 1; i++) {
      var k = i + j * GW;
      var x = (i - 0.5) * CS - u[k] * sp, y = (j - 0.5) * CS - v[k] * sp;
      u0[k] = sample(u, x, y); v0[k] = sample(v, x, y);
    }
    var t = u; u = u0; u0 = t; t = v; v = v0; v0 = t;   // Puffer tauschen
    boundary();
  }

  /**
   * @brief Macht die Strömung divergenzfrei (Druckprojektion).
   * @details Luft lässt sich kaum zusammendrücken. Der Druck wird mit 12
   * Gauß-Seidel-Schritten genähert und sein Gefälle von der Geschwindigkeit
   * abgezogen. Erst dadurch wird aus einer Kreisbewegung ein echter Wirbel.
   */
  function project() {
    for (var j = 1; j < GH - 1; j++) for (var i = 1; i < GW - 1; i++) {
      var k = i + j * GW;
      dv[k] = -0.5 * (u[k + 1] - u[k - 1] + v[k + GW] - v[k - GW]);
      pr[k] = 0;
    }
    for (var it = 0; it < 12; it++) {
      for (var j = 1; j < GH - 1; j++) for (var i = 1; i < GW - 1; i++) {
        var k = i + j * GW;
        pr[k] = (dv[k] + pr[k - 1] + pr[k + 1] + pr[k - GW] + pr[k + GW]) * 0.25;
      }
    }
    for (var j = 1; j < GH - 1; j++) for (var i = 1; i < GW - 1; i++) {
      var k = i + j * GW;
      u[k] -= 0.5 * (pr[k + 1] - pr[k - 1]);
      v[k] -= 0.5 * (pr[k + GW] - pr[k - GW]);
    }
    boundary();
  }

  /**
   * @brief Wirbelverstärkung (Vorticity Confinement).
   * @details Das grobe Gitter verschmiert kleine Wirbel schnell. Diese Funktion
   * gibt bestehenden Wirbeln etwas Schwung zurück. Wirbel unter einer
   * Mindeststärke bleiben unberührt, damit Reste auslaufen und sich die
   * Strömung nicht endlos selbst antreibt.
   * @param eps Stärke der Verstärkung (0 = aus; 0.06 bewährt)
   */
  function confine(eps) {
    for (var j = 1; j < GH - 1; j++) for (var i = 1; i < GW - 1; i++) {
      var k = i + j * GW;
      cu[k] = 0.5 * ((v[k + 1] - v[k - 1]) - (u[k + GW] - u[k - GW]));
    }
    for (var j = 2; j < GH - 2; j++) for (var i = 2; i < GW - 2; i++) {
      var k = i + j * GW;
      if (Math.abs(cu[k]) < 0.15) continue;   // schwache Restwirbel dürfen auslaufen
      var nx = 0.5 * (Math.abs(cu[k + 1]) - Math.abs(cu[k - 1]));
      var ny = 0.5 * (Math.abs(cu[k + GW]) - Math.abs(cu[k - GW]));
      var len = Math.sqrt(nx * nx + ny * ny) + 1e-5;
      u[k] += eps * (ny / len) * cu[k];
      v[k] -= eps * (nx / len) * cu[k];
    }
  }

  /**
   * @brief Bremst die gesamte Strömung ab (Reibung).
   * @param f Faktor pro Frame (z. B. 0.985 = 1,5 % Verlust je Frame)
   */
  function decay(f) {
    for (var k = 0; k < u.length; k++) { u[k] *= f; v[k] *= f; }
  }

  /**
   * @brief Gibt eine Bewegung als Kraft in das Strömungsfeld.
   * @details Die Kraft wirkt in einem weichen Kreis (Gauß-Verteilung, Radius
   * ca. 70 px) um die Position. Kreisende Bewegungen ergeben so Wirbel.
   * @param x  x-Position in Pixeln
   * @param y  y-Position in Pixeln
   * @param dx Bewegung in x-Richtung seit dem letzten Ereignis, in Pixeln
   * @param dy Bewegung in y-Richtung seit dem letzten Ereignis, in Pixeln
   */
  function stir(x, y, dx, dy) {
    var R = 70, r = Math.ceil(R / CS) + 1;
    var gi = Math.round(x / CS + 0.5), gj = Math.round(y / CS + 0.5);
    for (var j = gj - r; j <= gj + r; j++) for (var i = gi - r; i <= gi + r; i++) {
      if (i < 1 || j < 1 || i > GW - 2 || j > GH - 2) continue;
      var cx = (i - 0.5) * CS - x, cy = (j - 0.5) * CS - y;
      var w = Math.exp(-(cx * cx + cy * cy) / (R * R * 0.5));
      var k = i + j * GW;
      u[k] += dx * w * 0.35;
      v[k] += dy * w * 0.35;
    }
  }

  /**
   * @brief Grundwind zu einem Zeitpunkt.
   * @details Zwei langsame Sinuswellen mit krummen Frequenzen ergeben einen
   * Wind, der sich nicht erkennbar wiederholt. Dazu kommen kurze Böen in
   * dieselbe Richtung.
   * @param t Simulationszeit in Sekunden
   * @return Waagerechte Windgeschwindigkeit in Pixeln pro Frame (negativ = nach links)
   */
  function ambientWind(t) {
    var base = 0.35 * Math.sin(t * 0.05) + 0.22 * Math.sin(t * 0.13 + 2);
    var gust = Math.pow(Math.max(0, Math.sin(t * 0.29 + 3 * Math.sin(t * 0.07))), 4) * 1.0;
    return base + gust * (base < 0 ? -1 : 1);
  }

  /* =====================================================================
   * Flocken und Bildgröße
   * ===================================================================== */

  /**
   * @brief Erzeugt eine neue Flocke.
   * @param anywhere true: irgendwo im Bild (Start); false: knapp über dem oberen Rand
   * @return Flocke mit den Feldern
   *   - x, y: Position in Pixeln
   *   - z: Tiefe von 0 (fern) bis 1 (nah); bestimmt Größe, Tempo und Helligkeit
   *   - r: Radius in Pixeln
   *   - fall: Fallgeschwindigkeit bei Windstille
   *   - vx, vy: aktuelle Geschwindigkeit
   *   - k: wie schnell die Flocke der Luft folgt (kleine Flocken schneller)
   *   - ph, sw: Phase und Frequenz des Taumelns
   */
  function make(anywhere) {
    return init({}, anywhere);
  }

  /**
   * @brief Setzt eine bestehende Flocke neu auf (wie make(), aber ohne neues Objekt).
   * @param f Flocke, deren Felder überschrieben werden
   * @param anywhere wie bei make()
   * @return dieselbe Flocke f
   */
  function init(f, anywhere) {
    var z = Math.random();
    var fall = 0.3 + z * 1.1;
    f.x = Math.random() * W;
    f.y = anywhere ? Math.random() * H : -10;
    f.z = z;
    f.r = 0.6 + z * z * 3.2;
    f.fall = fall;
    f.vx = 0; f.vy = fall;
    f.k = 0.05 + (1 - z) * 0.05;
    f.ph = Math.random() * Math.PI * 2;
    f.sw = 0.6 + Math.random() * 1.2;
    return f;
  }

  /**
   * @brief Passt alles an die aktuelle Bildgröße und Stärke an.
   * @details Setzt die Canvas-Auflösung, überträgt die Schneedecke auf die neue
   * Säulenzahl, legt bei Bedarf das Strömungsgitter neu an und ergänzt oder
   * entfernt Flocken bis zur Sollmenge. Die Grundmenge richtet sich nach der
   * Bildfläche (eine Flocke je 2600 px², höchstens 700).
   */
  function resize() {
    // Auf dem TV mit halber Auflösung zeichnen; CSS streckt die Fläche auf Vollbild.
    dpr = TV ? 0.5 : Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var n = Math.ceil(W / COL) + 1;
    var old = ground;
    ground = new Float32Array(n);
    for (var i = 0; i < n; i++) ground[i] = old[Math.min(i, old.length - 1)] || 0;
    cols = n;
    initGrid();
    var target = Math.min(MAX_FLAKES, Math.round(Math.min(W * H / 2600, 700) * intensity));
    while (flakes.length < target) flakes.push(make(true));
    flakes.length = target;
  }

  /* =====================================================================
   * Eingabe: Zeiger der Magic Remote
   * ===================================================================== */

  var last = null;   // letzte Zeigerposition oder null, wenn der Zeiger weg ist

  /**
   * @brief Verarbeitet eine neue Zeigerposition.
   * @details Die Strecke seit der letzten Position wird als Kraft in die
   * Strömung gegeben. Sehr schnelle Sprünge werden auf 60 px begrenzt, damit
   * ein zuckender Zeiger keinen Orkan auslöst.
   * @param x x-Position in Pixeln
   * @param y y-Position in Pixeln
   */
  function moveTo(x, y) {
    if (last) {
      var dx = x - last.x, dy = y - last.y;
      var m = Math.sqrt(dx * dx + dy * dy);
      if (m > 60) { dx *= 60 / m; dy *= 60 / m; }
      stir(x, y, dx, dy);
    }
    last = { x: x, y: y };
  }

  /** @brief Vergisst die letzte Zeigerposition, damit der nächste Zeiger nicht „springt“. */
  function release() {
    last = null;
  }

  // Der Zeiger der Magic Remote kommt als normale Mausbewegung an.
  document.addEventListener('mousemove', function (e) { moveTo(e.clientX, e.clientY); });
  document.addEventListener('mouseleave', release);
  // webOS meldet, wenn der Zeiger aus- (z. B. bei Pfeiltasten) oder eingeblendet wird.
  document.addEventListener('cursorStateChange', function (e) {
    if (!e.detail || !e.detail.visibility) release();
  });
  // Touch nur als Komfort, um die Seite auch am Handy ausprobieren zu können.
  document.addEventListener('touchmove', function (e) {
    var t = e.touches[0];
    moveTo(t.clientX, t.clientY);
    e.preventDefault();
  }, { passive: false });
  document.addEventListener('touchend', release);

  /* =====================================================================
   * Buttons
   * ===================================================================== */

  var moreBtn = document.getElementById('more');
  var lessBtn = document.getElementById('less');
  var meltBtn = document.getElementById('melt');
  var gustBtn = document.getElementById('gust');
  var musicBtn = document.getElementById('music');   // Logik in musik.js
  var levelEl = document.getElementById('level');
  var countEl = document.getElementById('count');
  /** @brief Buttons in Bildschirmreihenfolge, für die Navigation mit Pfeiltasten. */
  var buttons = [lessBtn, moreBtn, meltBtn, gustBtn, musicBtn];

  // Beschriftung in ein eigenes <span> legen, damit sie sich ändern lässt,
  // ohne den farbigen Tastenpunkt davor zu löschen.
  buttons.forEach(function (b) {
    var s = document.createElement('span');
    s.textContent = b.lastChild.textContent;
    b.lastChild.remove();
    b.appendChild(s);
    b.label = s;
  });

  /**
   * @brief Wechselt die Stärke des Schneefalls.
   * @details Aktualisiert Anzeige und Buttons. Wird der fokussierte Button
   * dabei gesperrt (unterste oder oberste Stufe), springt der Fokus zum
   * Nachbarn, damit die Pfeiltasten-Bedienung nicht ins Leere läuft.
   * @param l gewünschter Index in #LEVELS (wird auf den gültigen Bereich begrenzt)
   */
  function setLevel(l) {
    level = Math.max(0, Math.min(LEVELS.length - 1, l));
    intensity = (reduce ? 0.35 : 1) * LEVELS[level];
    levelEl.textContent = '×' + LEVELS[level];
    var hadFocus = document.activeElement;
    moreBtn.disabled = level === LEVELS.length - 1;
    lessBtn.disabled = level === 0;
    moreBtn.label.textContent = moreBtn.disabled ? 'Schneesturm' : 'Mehr Schnee';
    if (hadFocus && hadFocus.disabled) {
      focusNext(buttons.indexOf(hadFocus), hadFocus === moreBtn ? -1 : 1);
    }
    resize();
    countEl.textContent = flakes.length.toLocaleString('de-DE');
  }

  /**
   * @brief Windstoß: setzt einen kräftigen Wirbel an eine zufällige Stelle.
   * @details Rührt einmal im Kreis (Radius 160 px), zufällig im oder gegen
   * den Uhrzeigersinn, im mittleren Bildbereich.
   */
  function gust() {
    var cx = W * (0.25 + Math.random() * 0.5), cy = H * (0.3 + Math.random() * 0.4);
    var dir = Math.random() < 0.5 ? -1 : 1, R = 160;
    for (var a = 0; a < Math.PI * 2; a += 0.2) {
      stir(cx + Math.cos(a) * R, cy + Math.sin(a) * R,
           -Math.sin(a) * 30 * dir, Math.cos(a) * 30 * dir);
    }
  }

  lessBtn.onclick = function () { setLevel(level - 1); };
  moreBtn.onclick = function () { setLevel(level + 1); };
  meltBtn.onclick = function () { for (var i = 0; i < ground.length; i++) ground[i] = 0; setLevel(0); };
  gustBtn.onclick = gust;

  /* =====================================================================
   * Eingabe: Tasten der Fernbedienung
   * ===================================================================== */

  /**
   * @brief Setzt den Fokus auf den nächsten bedienbaren Button.
   * @details Läuft im Kreis und überspringt gesperrte Buttons.
   * @param from Index des Ausgangsbuttons (-1 = keiner)
   * @param step +1 = nach rechts, -1 = nach links
   */
  function focusNext(from, step) {
    for (var n = 1; n <= buttons.length; n++) {
      var b = buttons[(from + step * n + buttons.length * n) % buttons.length];
      if (!b.disabled) { b.focus(); return; }
    }
  }

  /** @brief Tastencodes der LG-Fernbedienung (keyCode). */
  var KEY = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40,
    BACK: 461,
    RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406
  };

  /**
   * @brief Reagiert auf Tasten der Fernbedienung.
   * @details Pfeiltasten wechseln den Button, OK löst ihn aus (Browser-Standard),
   * die Farbtasten lösen ihre Aktion direkt aus. Zurück beendet die App; das
   * verlangt LG auf der Startansicht. Dafür steht in appinfo.json
   * „disableBackHistoryAPI“.
   * @param e Tastaturereignis
   */
  function onKey(e) {
    var i = buttons.indexOf(document.activeElement);
    switch (e.keyCode) {
      case KEY.LEFT:   focusNext(i < 0 ? 0 : i, -1); break;
      case KEY.RIGHT:  focusNext(i < 0 ? -1 : i, 1); break;
      case KEY.UP:
      case KEY.DOWN:   if (i < 0) focusNext(0, 1); break;
      case KEY.RED:    lessBtn.click(); break;
      case KEY.GREEN:  moreBtn.click(); break;
      case KEY.YELLOW: meltBtn.click(); break;
      case KEY.BLUE:   gust(); break;
      case KEY.BACK:   window.close(); break;
      default: return;
    }
    e.preventDefault();
  }
  document.addEventListener('keydown', onKey);

  addEventListener('resize', resize);
  setLevel(0);

  /* =====================================================================
   * Animation
   * ===================================================================== */

  var depthEl = document.getElementById('depth');
  var fpsEl = document.getElementById('fps');
  var t = 0;               // Simulationszeit in Sekunden
  var frame = 0;           // Frame-Zähler
  var liftDebt = 0;        // aufgewirbelte Schneemenge, für die noch Flocken fehlen (px Höhe)
  var fpsT = performance.now(), fpsF = 0;
  /** @brief Flocken je Tiefengruppe (0 = fern … 3 = nah), wird jeden Frame neu befüllt. */
  var groups = [[], [], [], []];
  /** @brief Flocken unter diesem Radius als Quadrat zeichnen (Kreise kosten mehr). */
  var smallR = TV ? 2.2 : 1.3;
  /** @brief Zeitstempel des vorigen Frames in ms (0 = noch keiner). */
  var lastNow = 0;

  /**
   * @brief Berechnet und zeichnet ein Bild. Wird per requestAnimationFrame
   * etwa 60-mal pro Sekunde aufgerufen.
   * @details Ablauf:
   * 1. Strömung fortschreiben
   * 2. Flocken bewegen; gelandete Flocken erhöhen die Schneedecke und starten neu
   * 3. Flocken zeichnen, gesammelt in vier Tiefengruppen (je ein Zeichenaufruf)
   * 4. Schnee aufwirbeln, wo die Strömung am Boden stark ist
   * 5. Schneedecke glätten (Schnee rutscht ab) und zeichnen
   * 6. Anzeige von Schneehöhe und Bildrate aktualisieren
   */
  function tick(now) {
    // Zeitschritt an die echte Framedauer koppeln: schafft das Gerät nur
    // 30 fps, rechnet jeder Frame doppelt so weit, damit der Schnee nicht
    // in Zeitlupe fällt. Begrenzt auf 3, damit Ruckler keine Sprünge machen.
    now = now || performance.now();
    var dtf = lastNow ? Math.min(3, Math.max(0.25, (now - lastNow) / 16.67)) : 1;
    lastNow = now;
    sp = SPEED * dtf;
    t += 0.016 * sp;
    frame++;

    // 1. Strömung
    advect();
    confine(0.06 * dtf);
    project();
    decay(Math.pow(0.985, dtf));

    // 2. Flocken bewegen
    var amb = ambientWind(t);
    groups[0].length = groups[1].length = groups[2].length = groups[3].length = 0;
    var groundCap = H * 0.6;           // Schneedecke höchstens 60 % der Bildhöhe

    for (var n = 0; n < flakes.length; n++) {
      var f = flakes[n];
      var hf = Math.min(1, (H - f.y) / (H * 0.25));   // Bodennähe bremst den Grundwind
      var depth = 0.35 + 0.65 * f.z;                  // ferne Flocken bewegen sich weniger
      var ax = amb * (0.3 + f.z) * (0.4 + 0.6 * hf)
               + sample(u, f.x, f.y) * depth
               + Math.sin(t * f.sw * 2 + f.ph) * 0.35 * f.z;   // Taumeln
      var ay = f.fall + sample(v, f.x, f.y) * depth;
      // Trägheit: Geschwindigkeit nähert sich der Luft nur schrittweise an
      f.vx += (ax - f.vx) * f.k * sp;
      f.vy += (ay - f.vy) * f.k * sp;
      f.x += f.vx * sp;
      f.y += f.vy * sp;

      // seitlich herauswehende Flocken kommen auf der anderen Seite wieder herein
      if (f.x < -5) f.x += W + 10; else if (f.x > W + 5) f.x -= W + 10;
      // nach oben nicht beliebig weit wegfliegen
      if (f.y < -40) { f.y = -40; f.vy = Math.abs(f.vy); }

      var ci = Math.max(0, Math.min(cols - 1, (f.x / COL) | 0));
      if (f.y >= H - ground[ci]) {
        // gelandet: nur nahe Flocken bleiben sichtbar liegen
        if (f.z > 0.35) ground[ci] = Math.min(ground[ci] + f.r * 0.35, groundCap);
        init(f, false);
        continue;
      }

      // 3. in Tiefengruppe sammeln
      groups[Math.min(3, (f.z * 4) | 0)].push(f);
    }
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#f4f7fb';
    for (var g = 0; g < 4; g++) {
      ctx.globalAlpha = 0.42 + g * 0.17;   // nahe Flocken heller
      // ein Pfad je Gruppe; kleine Flocken als Quadrat (spart Rechenzeit)
      var list = groups[g];
      ctx.beginPath();
      for (var q = 0; q < list.length; q++) {
        var fl = list[q];
        if (fl.r < smallR) {
          ctx.rect(fl.x - fl.r, fl.y - fl.r, fl.r * 2, fl.r * 2);
        } else {
          ctx.moveTo(fl.x + fl.r, fl.y);
          ctx.arc(fl.x, fl.y, fl.r, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 4. Aufwirbeln (jeden zweiten Frame reicht)
    if (frame % 2 === 0 && flakes.length) {
      for (var i = 0; i < cols; i++) {
        if (ground[i] < 0.5) continue;
        var x = i * COL, y = H - ground[i] - 4;
        var su = sample(u, x, y), sv = sample(v, x, y);
        var s = Math.sqrt(su * su + sv * sv);
        if (s < 2) continue;
        var amt = Math.min(ground[i], (s - 2) * 0.2);
        ground[i] -= amt;
        liftDebt += amt;
        // Für die abgetragene Menge Flocken in die Luft setzen. Jede Flocke
        // „kostet“ genau so viel, wie sie beim Landen wieder ablegt; so
        // entsteht beim Rühren kein zusätzlicher Schnee.
        while (liftDebt > 0) {
          var f = flakes[(Math.random() * flakes.length) | 0];
          init(f, false);
          f.z = 0.5 + Math.random() * 0.5;
          f.r = 0.6 + f.z * f.z * 3.2;
          f.fall = 0.3 + f.z * 1.1;
          f.k = 0.05 + (1 - f.z) * 0.05;
          liftDebt -= f.r * 0.35;
          f.x = x + (Math.random() - 0.5) * COL * 2;
          f.y = y;
          f.vx = su;
          f.vy = Math.min(sv, -0.5) - Math.random();
        }
      }
    }

    // 5. Schnee rutscht seitlich ab, damit weiche Verwehungen statt Nadeln entstehen
    for (var i = 1; i < cols - 1; i++) {
      var d = ground[i] - (ground[i - 1] + ground[i + 1]) / 2;
      if (d > 1.2) {
        var m = d * 0.25;
        ground[i] -= m; ground[i - 1] += m / 2; ground[i + 1] += m / 2;
      }
    }
    ctx.fillStyle = '#e9eef5';
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (var i = 0; i < cols; i++) ctx.lineTo(i * COL, H - ground[i]);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    // 6. Anzeige; 6 px Bildhöhe entsprechen gefühlt 1 cm Neuschnee
    if (frame % 20 === 0) {
      var s = 0;
      for (var i = 0; i < cols; i++) s += ground[i];
      depthEl.textContent = (s / cols / 6).toFixed(1).replace('.', ',');
    }
    // Bildrate: zeigt, ob der Fernseher die Flockenzahl schafft
    var now = performance.now();
    if (now - fpsT >= 1000) {
      var fps = Math.round((frame - fpsF) * 1000 / (now - fpsT));
      fpsEl.textContent = fps;
      // Auf dem TV: schafft das Gerät keine 30 fps, Obergrenze der Flocken um
      // 20 % senken (nicht unter 700). Wiederholt sich jede Sekunde, bis es reicht.
      if (TV && fps < 30 && flakes.length > 700) {
        MAX_FLAKES = Math.max(700, Math.round(flakes.length * 0.8));
        resize();
        countEl.textContent = flakes.length.toLocaleString('de-DE');
      }
      fpsT = now; fpsF = frame;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();
