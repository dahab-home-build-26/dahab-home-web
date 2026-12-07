// فلتر المكالمة على الويب (محمد على iPhone/Chrome). بيعدّل الفريم نفسه قبل ما يتبعت:
// الكاميرا بتترسم على canvas، بكسل بكسل (Safari مش بيدعم ctx.filter)، وبعدين
// captureStream. بيتفعّل بس لما التطبيق يطلب (armed) وقت المكالمة. مش متجرب على iPhone.
(function () {
  var cf = window.dahabCF = { armed: false, attached: false, m: null, smooth: 0, look: null, _stop: null };

  // ٢١٤: اللوك (بلاشر/ليب/تفتيح تحت العين/تفتيح عام/دفء) بيتحرق هنا كمان، زي
  // أندرويد بالظبط. الويب مالوش كشف وش (ML Kit مش موجود)، فبنقدّر مربع الوش من
  // لون البشرة: بنصغّر الفريم وناخد أكبر تجمّع لبكسلات لونها بشرة. لو ملقيناهوش،
  // التفتيح والدفء بيحصلوا برضه (مش محتاجين وش) والبلاشر والليب بيتخطّوا.
  function faceBox(data, w, h) {
    var step = 4, x, y, i, n = 0, minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
    for (y = 0; y < h; y += step) {
      for (x = 0; x < w; x += step) {
        i = (y * w + x) * 4;
        var r = data[i], g = data[i + 1], b = data[i + 2];
        var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (r > 90 && g > 38 && b > 18 && mx - mn > 12 && r - g > 10 && r > b) {
          n++;
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    var tot = (w / step) * (h / step);
    if (n < tot * 0.02 || maxX <= minX || maxY <= minY) return null;
    // الوش عادةً في النص الأعلى من التجمّع: بناخد أعرض جزء منه.
    var bw = maxX - minX, bh = maxY - minY;
    if (bw < w * 0.08 || bh < h * 0.08) return null;
    var fx = minX + bw * 0.1, fw = bw * 0.8;
    var fy = minY, fh = Math.min(bh, bw * 1.2);
    return { x: fx, y: fy, w: fw, h: fh };
  }

  // بكسل لون بشرة؟ البقع بتترسم على البشرة بس، عشان ما تنزّش على الشعر
  // أو الخلفية عند حدود الوش.
  function isSkin(r, g, b) {
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    return r > 90 && g > 38 && b > 18 && mx - mn > 12 && r - g > 10 && r > b;
  }

  // بيضاوي ناعم: ألفا ١ في المركز وصفر عند الحرف، ومقصوص على البشرة.
  function blob(data, w, h, cx, cy, rx, ry, rgb, a) {
    if (a <= 0.005) return;
    var x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(w - 1, Math.ceil(cx + rx));
    var y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(h - 1, Math.ceil(cy + ry));
    for (var y = y0; y <= y1; y++) {
      for (var x = x0; x <= x1; x++) {
        var dx = (x - cx) / rx, dy = (y - cy) / ry, d = dx * dx + dy * dy;
        if (d >= 1) continue;
        var i = (y * w + x) * 4;
        if (!isSkin(data[i], data[i + 1], data[i + 2])) continue;
        var k = (1 - d) * a;
        data[i] = data[i] + (rgb[0] - data[i]) * k;
        data[i + 1] = data[i + 1] + (rgb[1] - data[i + 1]) * k;
        data[i + 2] = data[i + 2] + (rgb[2] - data[i + 2]) * k;
      }
    }
  }

  function applyLook(data, w, h, look) {
    var i, n = w * h * 4;
    if (look.brighten > 0.01) {
      var ba = Math.min(0.42, look.brighten * 0.42);
      for (i = 0; i < n; i += 4) {
        data[i] += (255 - data[i]) * ba;
        data[i + 1] += (255 - data[i + 1]) * ba;
        data[i + 2] += (255 - data[i + 2]) * ba;
      }
    }
    if (Math.abs(look.warm) > 0.01) {
      var wa = Math.min(0.5, Math.abs(look.warm));
      for (i = 0; i < n; i += 4) {
        data[i] += (look.warm > 0 ? 20 : -20) * wa;
        data[i + 2] -= (look.warm > 0 ? 16 : -16) * wa;
      }
    }
    if (look.blush < 0.01 && look.lip < 0.01 && look.eye < 0.01) return;
    var fb = faceBox(data, w, h);
    if (!fb) return;
    var fx = fb.x, fy = fb.y, fw = fb.w, fh = fb.h;
    blob(data, w, h, fx + fw * 0.29, fy + fh * 0.60, fw * 0.15, fh * 0.10, [255, 143, 163], look.blush * 0.34);
    blob(data, w, h, fx + fw * 0.71, fy + fh * 0.60, fw * 0.15, fh * 0.10, [255, 143, 163], look.blush * 0.34);
    blob(data, w, h, fx + fw * 0.50, fy + fh * 0.77, fw * 0.16, fh * 0.055, [214, 51, 108], look.lip * 0.55);
    blob(data, w, h, fx + fw * 0.34, fy + fh * 0.53, fw * 0.13, fh * 0.05, [255, 246, 232], look.eye * 0.20);
    blob(data, w, h, fx + fw * 0.66, fy + fh * 0.53, fw * 0.13, fh * 0.05, [255, 246, 232], look.eye * 0.20);
  }

  // data: RGBA، m: مصفوفة ٢٠ (٤x٥ زي ColorFilter.matrix في Flutter، الإزاحة ٠..٢٥٥)، smooth ٠..١
  cf.apply = function (data, w, h, m, smooth, look) {
    var n = w * h * 4, i;
    if (smooth > 0.01) {
      var src = new Uint8ClampedArray(data), tmp = new Uint8ClampedArray(n), R = 2, x, y, k, c, s, cnt;
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
        for (c = 0; c < 3; c++) {
          s = 0; cnt = 0;
          for (k = -R; k <= R; k++) { var xx = x + k; if (xx >= 0 && xx < w) { s += src[(y * w + xx) * 4 + c]; cnt++; } }
          tmp[(y * w + x) * 4 + c] = s / cnt;
        }
      }
      var blur = new Uint8ClampedArray(n);
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
        for (c = 0; c < 3; c++) {
          s = 0; cnt = 0;
          for (k = -R; k <= R; k++) { var yy = y + k; if (yy >= 0 && yy < h) { s += tmp[(yy * w + x) * 4 + c]; cnt++; } }
          blur[(y * w + x) * 4 + c] = s / cnt;
        }
      }
      for (i = 0; i < n; i += 4) {
        var l0 = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
        var l1 = 0.299 * blur[i] + 0.587 * blur[i + 1] + 0.114 * blur[i + 2];
        var d = Math.abs(l0 - l1), wt = smooth * Math.max(0, 1 - d / 36);
        data[i] = src[i] + (blur[i] - src[i]) * wt;
        data[i + 1] = src[i + 1] + (blur[i + 1] - src[i + 1]) * wt;
        data[i + 2] = src[i + 2] + (blur[i + 2] - src[i + 2]) * wt;
      }
    }
    if (m) {
      for (i = 0; i < n; i += 4) {
        var r = data[i], g = data[i + 1], b = data[i + 2];
        data[i] = m[0] * r + m[1] * g + m[2] * b + m[4];
        data[i + 1] = m[5] * r + m[6] * g + m[7] * b + m[9];
        data[i + 2] = m[10] * r + m[11] * g + m[12] * b + m[14];
      }
    }
    if (look && look.on) applyLook(data, w, h, look);
  };

  // look: {lip, blush, eye, brighten, smooth, warm} — نفس أرقام أندرويد.
  cf.set = function (m, smooth, look) {
    cf.m = m && m.length === 20 ? m : null;
    cf.smooth = smooth || 0;
    if (look && look.length >= 6) {
      var L = { lip: look[0] || 0, blush: look[1] || 0, eye: look[2] || 0,
                brighten: look[3] || 0, smooth: look[4] || 0, warm: look[5] || 0 };
      L.on = L.lip > 0.01 || L.blush > 0.01 || L.eye > 0.01 || L.brighten > 0.01 || L.warm > 0.01;
      cf.look = L;
    } else {
      cf.look = null;
    }
  };
  cf.arm = function (on) { cf.armed = !!on; };
  cf.detach = function () { cf.attached = false; if (cf._stop) { try { cf._stop(); } catch (e) {} cf._stop = null; } };

  var md = navigator.mediaDevices;
  if (!md || !md.getUserMedia || typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return;
  var orig = md.getUserMedia.bind(md);
  md.getUserMedia = function (c) {
    return orig(c).then(function (stream) {
      if (!cf.armed || !c || !c.video || !stream.getVideoTracks().length) return stream;
      try {
        cf.detach();
        var vt = stream.getVideoTracks()[0];
        var st = vt.getSettings ? vt.getSettings() : {};
        var sw = st.width || 640, sh = st.height || 480, sc = Math.min(1, 640 / sw);
        var w = Math.round(sw * sc), h = Math.round(sh * sc);
        var v = document.createElement('video');
        v.muted = true; v.playsInline = true; v.setAttribute('playsinline', '');
        v.srcObject = new MediaStream([vt]);
        v.play().catch(function () {});
        var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        var ctx = cv.getContext('2d', { willReadFrequently: true });
        var timer = setInterval(function () {
          if (v.readyState < 2) return;
          ctx.drawImage(v, 0, 0, w, h);
          if (cf.m || cf.smooth > 0.01 || (cf.look && cf.look.on)) {
            var img = ctx.getImageData(0, 0, w, h);
            cf.apply(img.data, w, h, cf.m, cf.smooth, cf.look);
            ctx.putImageData(img, 0, 0);
          }
        }, 40);
        var out = cv.captureStream(25).getVideoTracks()[0];
        var stopOrig = out.stop.bind(out);
        var done = false;
        cf._stop = function () { if (done) return; done = true; clearInterval(timer); try { vt.stop(); } catch (e) {} try { stopOrig(); } catch (e) {} v.srcObject = null; };
        out.stop = function () { cf.attached = false; cf._stop && cf._stop(); };
        var res = new MediaStream();
        res.addTrack(out);
        stream.getAudioTracks().forEach(function (a) { res.addTrack(a); });
        cf.attached = true;
        return res;
      } catch (e) { cf.attached = false; return stream; }
    });
  };
})();
