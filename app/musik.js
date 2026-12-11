/**
 * @file musik.js
 * @brief Leise Spieluhr-Begleitmusik: „Leise rieselt der Schnee“, in Schleife.
 *
 * @details
 * Die Töne werden mit der Web Audio API erzeugt; es gibt keine Audiodatei.
 * Jede Note ist ein kurzer, glockenartiger Anschlag (Grundton plus leiser
 * Oberton, schneller Einsatz, langes Ausklingen) wie bei einer Spieluhr.
 *
 * Herkunft der Noten: Melodie gemeinfrei (Eduard Ebel, †1905). Noten und
 * Begleitung einer Strophe übernommen aus der MIDI-Datei
 * „Leise rieselt der Schnee.mid“ von Rabanus Flavus (Peter Gerloff),
 * Wikimedia Commons, Lizenz CC0 1.0 (keine Namensnennung nötig):
 * https://commons.wikimedia.org/wiki/File:Leise_rieselt_der_Schnee.mid
 * Melodie aus der Celesta-Spur, Begleitung aus der Gitarren-Spur
 * (Töne unter C3 eine Oktave höher gelegt).
 *
 * Bedienung: Button „Musik“ oder Play/Pause-Taste der Fernbedienung.
 *
 * Kompatibilität: ES5, nur Web-Audio-Funktionen, die Chromium 38
 * (webOS 3.x) kennt.
 */
(function () {
  'use strict';

  var AC = window.AudioContext || window.webkitAudioContext;
  var btn = document.getElementById('music');
  if (!AC) {                       // ohne Web Audio: Button ausblenden
    btn.style.display = 'none';
    return;
  }

  /** @brief Melodie als Paare (Schlag, MIDI-Tonhöhe); Schlag 0 = Beginn der Strophe. */
  var MEL = [0,83, 2,83, 3,81, 4,83, 5,81, 6,79, 12,79, 14,76, 15,79, 16,78, 17,76, 18,74,
             24,81, 25,80, 26,81, 27,84, 28,83, 29,81, 30,79, 36,81, 37.5,76, 38,76, 39,78,
             40,76, 41,78, 42,79];
  /** @brief Begleitung als Paare (Schlag, MIDI-Tonhöhe). */
  var ACC = [0,55, 0,74, 0,79, 3,62, 3,72, 3,76, 6,67, 6,71, 6,74, 9,55, 12,64, 12,71, 12,76,
             15,60, 15,69, 15,76, 18,62, 18,66, 18,69, 21,50, 24,69, 24,72, 24,76, 27,62, 27,74,
             27,77, 30,64, 30,71, 30,76, 33,62, 36,61, 36,69, 36,79, 39,57, 39,72, 39,74, 42,55,
             42,71, 42,74, 43,59, 44,62, 44,69, 44,76, 45,67, 45,71, 45,74];

  /** @brief Dauer eines Schlags in Sekunden (gemächlicher als das Original). */
  var BEAT = 0.42;
  /** @brief Länge einer Strophe inkl. Pause bis zur Wiederholung, in Schlägen. */
  var LOOP = 54;
  /** @brief Gesamtlautstärke (0 … 1); bewusst sehr leise. */
  var VOLUME = 0.12;

  var ctx = null;          // AudioContext, erst beim ersten Einschalten angelegt
  var master = null;       // Hauptregler, darüber wird ein- und ausgeblendet
  var on = false;          // Musik eingeschaltet?
  var timer = null;        // Intervall des Planers
  var loopStart = 0;       // Zeitpunkt (ctx.currentTime) des Beginns der aktuellen Strophe
  var nextMel = 0, nextAcc = 0;   // nächster einzuplanender Index in MEL / ACC

  /**
   * @brief Spielt einen Spieluhr-Ton.
   * @param time Startzeit in Sekunden (ctx.currentTime-Skala)
   * @param midi Tonhöhe als MIDI-Nummer
   * @param vol  Lautstärke des Tons (0 … 1, vor dem Hauptregler)
   */
  function pling(time, midi, vol) {
    var f = 440 * Math.pow(2, (midi - 69) / 12);
    var len = 2.2;                                   // Ausklingzeit in s
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(vol, time + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, time + len);
    g.connect(master);

    var o1 = ctx.createOscillator();                 // Grundton
    o1.type = 'sine';
    o1.frequency.value = f;
    o1.connect(g);

    // glockenartiger Oberton: leiser und schneller verklingend
    var g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, time);
    g2.gain.exponentialRampToValueAtTime(vol * 0.25, time + 0.003);
    g2.gain.exponentialRampToValueAtTime(0.0001, time + 0.4);
    g2.connect(master);
    var o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = f * 4;
    o2.connect(g2);

    o1.start(time); o2.start(time);
    o1.stop(time + len); o2.stop(time + 0.45);
  }

  /**
   * @brief Plant die Töne der nächsten halben Sekunde ein.
   * @details Läuft alle 150 ms. Die Töne werden mit genauer Startzeit an die
   * Web Audio API übergeben, so bleibt der Takt auch dann gleichmäßig, wenn
   * die Animation gerade viel Rechenzeit braucht.
   */
  function schedule() {
    var until = ctx.currentTime + 0.5;
    for (;;) {
      var tm = nextMel < MEL.length ? loopStart + MEL[nextMel] * BEAT : Infinity;
      var ta = nextAcc < ACC.length ? loopStart + ACC[nextAcc] * BEAT : Infinity;
      if (tm === Infinity && ta === Infinity) {      // Strophe fertig: nächste Runde
        loopStart += LOOP * BEAT;
        nextMel = nextAcc = 0;
        continue;
      }
      if (Math.min(tm, ta) > until) break;
      if (tm <= ta) { pling(tm, MEL[nextMel + 1], 0.9); nextMel += 2; }
      else          { pling(ta, ACC[nextAcc + 1], 0.3); nextAcc += 2; }
    }
  }

  /** @brief Schaltet die Musik ein (mit sanftem Einblenden, von vorn). */
  function start() {
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
    }
    if (ctx.resume) ctx.resume();
    var now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(VOLUME, now + 1.5);
    loopStart = now + 0.3;
    nextMel = nextAcc = 0;
    timer = setInterval(schedule, 150);
    schedule();
    on = true;
    update();
  }

  /** @brief Schaltet die Musik aus (sanft ausblenden). */
  function stop() {
    clearInterval(timer);
    timer = null;
    var now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(0, now + 0.6);
    on = false;
    update();
  }

  /** @brief Schaltet um. */
  function toggle() {
    if (on) stop(); else start();
  }

  /** @brief Passt die Beschriftung des Buttons an. */
  function update() {
    (btn.label || btn).textContent = on ? 'Musik aus' : 'Musik an';
  }

  btn.onclick = toggle;

  // Play/Pause-Tasten der Fernbedienung
  document.addEventListener('keydown', function (e) {
    if (e.keyCode === 415 || e.keyCode === 19 || e.keyCode === 10252) {   // Play, Pause, Play/Pause
      toggle();
      e.preventDefault();
    }
  });

  // App im Hintergrund (Home-Taste, anderer Eingang): Musik pausieren
  document.addEventListener('visibilitychange', function () {
    if (!ctx) return;
    if (document.hidden && on) { stop(); on = true; }   // merken, dass sie an war
    else if (!document.hidden && on && !timer) start();
  });

  // Beim Start einschalten. Verweigert der Browser Ton ohne Bedienung
  // (Desktop-Browser), startet sie beim ersten Tastendruck oder Klick.
  start();
  function unlock() {
    if (ctx && ctx.state === 'suspended') ctx.resume();
    document.removeEventListener('keydown', unlock, true);
    document.removeEventListener('click', unlock, true);
  }
  document.addEventListener('keydown', unlock, true);
  document.addEventListener('click', unlock, true);
})();
