// ٢٢٦: تسجيل الصوت على الويب. المتصفح مفيش فيه ملفات زي الموبايل، فالتسجيل
// بيرجع blob، والـblob بيتقرا بايتس وبيترفع زي أي ميديا تانية.
//
// ليه الملف ده موجود أصلًا: الباكدج اللي على أندرويد (record_web) بتجرب تلات
// سلاسل بس لـAAC: audio/mp4;codecs=mp4a و audio/mp4;codecs=mp4a.40.2 و
// audio/aac. فيه تقارير إن سفاري على iOS بيرفض السلاسل الصارمة دي وبيقبل
// audio/mp4 العادية. لو التلاتة اتقفلوا، الباكدج بترفض تبدأ خالص. عشان كده
// بنسأل الأول: لو ولا واحدة مدعومة، بنسجل إحنا هنا بـMediaRecorder مثبّت على
// audio/mp4 بدل ما نقول للمستخدم إن المتصفح مش بيسجل.
//
// كل حاجة محلية على الجهاز: مفيش رفع ولا سيرفر.
(function () {
  var dv = (window.dahabVoice = window.dahabVoice || {});

  // نفس التلاتة اللي الباكدج بتجربها.
  var PKG = ['audio/mp4;codecs=mp4a', 'audio/mp4;codecs=mp4a.40.2', 'audio/aac'];
  // وده اللي إحنا بنجربه: نفس التلاتة، وبعدهم الحاوية العادية (اللي سفاري
  // بتقبلها في التقارير)، وبعدهم webm/opus لكروم/فايرفوكس.
  var PREF = PKG.concat(['audio/mp4', 'audio/webm;codecs=opus']);

  function ok(t) {
    try { return !!(window.MediaRecorder && MediaRecorder.isTypeSupported(t)); } catch (e) { return false; }
  }

  dv.supported = function () { return JSON.stringify(PREF.filter(ok)); };
  dv.packageSupported = function () { return JSON.stringify(PKG.filter(ok)); };

  var mr = null, stream = null, chunks = [], t0 = 0, mime = '', stopRes = null, stopRej = null;

  function cleanup() {
    try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    stream = null; mr = null; chunks = [];
  }

  // بتبدأ تسجيل وترجّع {mime} — النوع اللي اشتغل فعلًا.
  dv.start = function (type) {
    return new Promise(function (resolve, reject) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { reject(new Error('no getUserMedia')); return; }
      var t = (type && ok(type)) ? type : (PREF.filter(ok)[0] || '');
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
        stream = s; chunks = []; t0 = Date.now();
        var opts = t ? { mimeType: t } : undefined;
        mr = new MediaRecorder(s, opts);
        mime = mr.mimeType || t || '';
        mr.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        mr.onerror = function () {
          if (stopRej) { var r = stopRej; stopRej = null; stopRes = null; r(new Error('recorder error')); }
          cleanup();
        };
        mr.onstop = function () {
          var blob = new Blob(chunks, { type: mime || 'audio/mp4' });
          var fr = new FileReader();
          fr.onload = function () {
            var b64 = String(fr.result || '');
            var i = b64.indexOf(',');
            var out = JSON.stringify({ b64: i >= 0 ? b64.slice(i + 1) : b64, mime: mime || 'audio/mp4', ms: Date.now() - t0 });
            cleanup();
            if (stopRes) { var r = stopRes; stopRes = null; stopRej = null; r(out); }
          };
          fr.onerror = function () {
            if (stopRej) { var r = stopRej; stopRej = null; stopRes = null; r(new Error('read failed')); }
            cleanup();
          };
          fr.readAsDataURL(blob);
        };
        mr.start();
        resolve(JSON.stringify({ mime: mime }));
      }).catch(function (e) { reject(e); });
    });
  };

  // بتبطّل التسجيل وترجّع {b64, mime, ms}.
  dv.stop = function () {
    return new Promise(function (resolve, reject) {
      if (!mr || mr.state === 'inactive') { reject(new Error('not recording')); return; }
      stopRes = resolve; stopRej = reject;
      try { mr.stop(); } catch (e) { stopRes = null; stopRej = null; reject(e); }
    });
  };

  // بايتس الـblob اللي الباكدج بترجّعه من stop() (بلوب URL مش ملف).
  dv.bytes = function (url) {
    return new Promise(function (resolve, reject) {
      fetch(url).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
        var bytes = new Uint8Array(buf), bin = '', i, n = 0x8000;
        for (i = 0; i < bytes.length; i += n) { bin += String.fromCharCode.apply(null, bytes.subarray(i, i + n)); }
        resolve(btoa(bin));
      }).catch(reject);
    });
  };
})();
