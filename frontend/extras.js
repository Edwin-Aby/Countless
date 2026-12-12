import QRCode from "qrcode";
import { parseMoney, moneyText, weeklyBudget, validateSharedSettings } from "./domain.js";
import { requestSharedImage } from "./share-receiver.js";

const $ = (selector) => document.querySelector(selector);
const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const button = (id, label, primary = false) =>
  `<button class="btn ${primary ? "pri" : ""}" id="${id}" type="button">${esc(label)}</button>`;

/** Photos remain in transient memory only. Never use URLs, app storage or caches for them. */
export function initExtras({
  t,
  lang,
  getState,
  applyShared,
  onAmount,
  onSharedStart,
  onSharedIntended,
  toast,
}) {
  let photoContext = "price",
    sharedPhoto = false,
    reading = false,
    pendingInstall = null;
  const dialog = $("#photo-dialog"),
    fileInput = $("#photo-input"),
    cameraInput = $("#photo-camera-input");
  const openDialog = () => {
    if (!dialog.open) dialog.showModal();
  };
  const privacyLine = () =>
    sharedPhoto ? `<p class="muted" style="margin-top:12px">${esc(t("privacy"))}</p>` : "";
  const cancelPhoto = () => {
    sharedPhoto = false;
    dialog.close();
  };
  function intendedPayment() {
    dialog.innerHTML = `<h3 id="photo-title">${esc(t("shared_intended"))}</h3><label for="share-want" class="lab">${esc(t("meant_pay"))}</label><div class="money sm"><span>₹</span><input id="share-want" inputmode="decimal" autocomplete="off" placeholder="0"></div><div id="share-error" role="status"></div><p class="muted">${esc(t("upi_scope"))}</p><div class="row">${button("share-check", t("check_it"), true)}${button("share-cancel", t("cancel"))}</div>`;
    openDialog();
    const check = () => {
      const amount = parseMoney($("#share-want").value);
      if (amount === null || amount <= 0) {
        $("#share-error").textContent = t(amount === null ? "invalid_amount" : "positive_amount");
        return;
      }
      dialog.close();
      onSharedIntended(amount);
    };
    $("#share-check").onclick = check;
    $("#share-want").onkeydown = (event) => {
      if (event.key === "Enter") check();
    };
    $("#share-cancel").onclick = () => dialog.close();
    $("#share-want").focus();
  }
  function usePhotoAmount(amount) {
    const fromShare = sharedPhoto;
    sharedPhoto = false;
    dialog.close();
    onAmount(photoContext, amount);
    if (fromShare) intendedPayment();
  }
  function correction(message = t("photo_failed"), initial = "") {
    dialog.innerHTML = `<h3 id="photo-title">${esc(t("type_amount"))}</h3><p>${esc(message)}</p>${privacyLine()}<label for="photo-fix" class="lab">${esc(t("type_amount"))}</label><div class="money sm"><span>₹</span><input id="photo-fix" inputmode="decimal" autocomplete="off" value="${esc(initial)}"></div><div id="photo-error" role="status"></div><div class="row">${button("photo-use", t("use_amount"), true)}${button("photo-cancel", t("cancel"))}</div>`;
    openDialog();
    $("#photo-use").onclick = () => {
      const amount = parseMoney($("#photo-fix").value);
      if (amount === null || amount <= 0) {
        $("#photo-error").textContent = t("invalid_amount");
        return;
      }
      usePhotoAmount(amount);
    };
    $("#photo-cancel").onclick = cancelPhoto;
    $("#photo-fix").focus();
  }
  function photoChoices() {
    dialog.innerHTML = `<h3 id="photo-title">${esc(t("photo_title"))}</h3><p>${esc(t("photo_disclosure"))}</p><div class="photo-sources">${button("photo-camera", t("photo_camera"), true)}${button("photo-choose", t("photo_gallery"))}</div><p class="muted">${esc(t("privacy"))}</p><div class="row">${button("photo-cancel", t("cancel"))}</div>`;
    openDialog();
    const openPicker = (input) => {
      input.value = "";
      // Close the modal before the native camera/gallery takes over. The hidden
      // inputs live permanently in the document, outside this re-rendered dialog.
      if (dialog.open) dialog.close();
      input.click();
    };
    $("#photo-camera").onclick = () => openPicker(cameraInput);
    $("#photo-choose").onclick = () => openPicker(fileInput);
    $("#photo-cancel").onclick = cancelPhoto;
  }
  function scan(context) {
    photoContext = context;
    sharedPhoto = false;
    if (!navigator.onLine) {
      correction(t("photo_offline"));
      return;
    }
    photoChoices();
  }
  $("#ck-scan").onclick = () => scan("price");
  $("#ch-scan").onclick = () => scan("change");
  $("#up-scan").onclick = () => scan("upi");
  for (const input of [cameraInput, fileInput]) {
    input.addEventListener("change", async () => {
      const file = input.files?.[0], context = photoContext;
      input.value = "";
      if (!file) return;
      try {
        await readPhoto(file, context);
      } finally {
        input.value = "";
      }
    });
  }
  function readingPhoto() {
    dialog.innerHTML = `<h3 id="photo-title">${esc(t("photo_title"))}</h3><div class="photo-reading" role="status" aria-live="polite"><span class="photo-spinner" aria-hidden="true"></span><span>${esc(t("reading_photo"))}</span></div><p class="muted">${esc(t("privacy"))}</p>${sharedPhoto ? `<p class="muted">${esc(t("photo_disclosure"))}</p>` : ""}`;
    dialog.setAttribute("aria-busy", "true");
    openDialog();
  }
  async function resizedJpeg(file) {
    let source, objectUrl = "";
    try {
      if (typeof createImageBitmap === "function") {
        // from-image applies EXIF orientation before dimensions and drawImage.
        try {
          source = await createImageBitmap(file, { imageOrientation: "from-image" });
        } catch {
          source = null;
        }
      }
      if (!source) {
        objectUrl = URL.createObjectURL(file);
        source = new Image();
        source.src = objectUrl;
        if (typeof source.decode === "function") await source.decode();
        else await new Promise((resolve, reject) => {
          source.onload = resolve;
          source.onerror = () => reject(new Error("decode"));
        });
      }
      const width = source.width || source.naturalWidth,
        height = source.height || source.naturalHeight;
      if (!width || !height) throw new Error("dimensions");
      const scale = Math.min(1, 2048 / Math.max(width, height)),
        canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("canvas");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob((output) => output ? resolve(output) : reject(new Error("jpeg")), "image/jpeg", 0.85);
      });
      canvas.width = 1;
      canvas.height = 1;
      return blob;
    } finally {
      source?.close?.();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
  }
  function readAsDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("read"));
      reader.readAsDataURL(blob);
    });
  }
  function photoFailure() {
    dialog.removeAttribute("aria-busy");
    dialog.innerHTML = `<h3 id="photo-title">${esc(t("photo_title"))}</h3><p class="photo-failure" role="alert">${esc(t("photo_failed"))}</p><p class="muted">${esc(t("privacy"))}</p><div class="photo-sources">${button("photo-retry", t("photo_retry"), true)}${button("photo-type", t("photo_type"))}</div>`;
    openDialog();
    $("#photo-retry").onclick = photoChoices;
    $("#photo-type").onclick = () => correction(t("type_amount"));
  }
  function confirmPhotoAmount(amount) {
    dialog.innerHTML = `<h3 id="photo-title">${esc(t("photo_read", { a: moneyText(amount) }))}</h3><p class="dialog-amount">${esc(moneyText(amount))}</p>${privacyLine()}<div class="row">${button("photo-yes", t("yes"), true)}${button("photo-fix-button", t("fix"))}${button("photo-cancel", t("cancel"))}</div>`;
    $("#photo-yes").onclick = () => usePhotoAmount(amount);
    $("#photo-fix-button").onclick = () => correction(t("type_amount"), amount);
    $("#photo-cancel").onclick = cancelPhoto;
  }
  function parsedAmount(value) {
    const amount = parseMoney(value);
    return amount !== null && amount > 0 ? amount : null;
  }
  function cleanChoices(items) {
    if (!Array.isArray(items)) return [];
    return items.flatMap((item) => {
      const amount = parsedAmount(item?.amount);
      if (amount === null) return [];
      const label = typeof item?.label === "string" && item.label.trim()
        ? item.label.trim()
        : t("photo_total");
      return [{ label, amount }];
    });
  }
  function photoCandidateChoices(data, finalAmount, fallbackAmount, confidence) {
    const candidates = cleanChoices(data.candidates),
      amounts = cleanChoices(data.amounts),
      hasFinalAmount = finalAmount !== null,
      availableAmount = finalAmount ?? fallbackAmount,
      lowConfidence = !(Number(confidence) >= 0.75),
      needsChoice = candidates.length > 1 || lowConfidence ||
        (!hasFinalAmount && (candidates.length > 0 || amounts.length > 0 || availableAmount !== null));
    if (!needsChoice) return false;
    const choices = candidates.length
      ? candidates
      : amounts.length
        ? amounts
        : availableAmount !== null
          ? [{ label: t("photo_total"), amount: availableAmount }]
          : [];
    if (!choices.length) return false;
    dialog.innerHTML = `<h3 id="photo-title">${esc(t("photo_total_question"))}</h3>${privacyLine()}<div class="photo-candidates" role="group" aria-labelledby="photo-title">${choices.map((choice, index) => `<button class="btn photo-candidate" id="photo-candidate-${index}" type="button" aria-label="${esc(`${choice.label}, ${moneyText(choice.amount)}`)}"><span class="photo-candidate-label">${esc(choice.label)}</span><span class="photo-candidate-amount">${esc(moneyText(choice.amount))}</span></button>`).join("")}</div><div class="row photo-candidate-actions">${button("photo-type", t("photo_type"))}${button("photo-cancel", t("cancel"))}</div>`;
    openDialog();
    choices.forEach((choice, index) => {
      $(`#photo-candidate-${index}`).onclick = () => confirmPhotoAmount(choice.amount);
    });
    $("#photo-type").onclick = () => correction(t("type_amount"));
    $("#photo-cancel").onclick = cancelPhoto;
    $("#photo-candidate-0").focus();
    return true;
  }
  async function readPhoto(file, context = photoContext) {
    let image = null,
      timer = null;
    photoContext = context;
    reading = true;
    dialog.removeAttribute("aria-busy");
    readingPhoto();
    try {
      if (!navigator.onLine) throw new Error("offline");
      if (!file || file.size <= 0 || (file.type && !file.type.startsWith("image/")))
        throw new Error("image");
      const jpeg = await resizedJpeg(file);
      image = await readAsDataUrl(jpeg);
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), 20000);
      const response = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ image, context: photoContext === "change" ? "price" : photoContext }),
        signal: controller.signal,
      });
      image = null;
      if (!response.ok) throw new Error("scan");
      const data = await response.json();
      if (!data) {
        photoFailure();
        return;
      }
      const isUpi = data.kind === "upi_screen" || photoContext === "upi",
        finalAmount = Object.hasOwn(data, "final_amount")
          ? parsedAmount(data.final_amount)
          : parsedAmount(data.amount),
        fallbackAmount = parsedAmount(data.amount),
        amount = isUpi
          ? fallbackAmount ?? finalAmount
          : finalAmount;
      if (data.currency !== "INR") {
        const hasReadableAmount = finalAmount !== null || fallbackAmount !== null ||
          cleanChoices(data.candidates).length > 0 || cleanChoices(data.amounts).length > 0;
        if (isUpi || !hasReadableAmount) photoFailure();
        else correction(t("type_amount"));
        return;
      }
      if (isUpi) {
        // UPI retains its existing single-amount, confidence-gated confirmation flow.
        if (!(Number(data.confidence) >= 0.75) || amount === null) {
          photoFailure();
          return;
        }
        photoContext = "upi";
        confirmPhotoAmount(amount);
        return;
      }
      if (photoCandidateChoices(data, amount, fallbackAmount, data.confidence)) return;
      if (amount === null) {
        photoFailure();
        return;
      }
      // Even a high-confidence result never enters a money screen without confirmation.
      confirmPhotoAmount(amount);
    } catch {
      photoFailure();
    } finally {
      reading = false;
      image = null;
      if (timer !== null) clearTimeout(timer);
      dialog.removeAttribute("aria-busy");
    }
  }
  async function sharedScreenshot() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("share")) return;
    photoContext = "upi";
    sharedPhoto = true;
    onSharedStart();
    const clearToken = () => {
      url.searchParams.delete("share");
      history.replaceState(null, "", url.pathname + url.search + url.hash);
    };
    let received = null;
    try {
      const token = url.searchParams.get("share");
      received = token === "unavailable"
        ? { error: "share_unavailable" }
        : await requestSharedImage(token);
      clearToken();
      if (received.error || !received.file) {
        const key = ["photo_size", "shared_image_only"].includes(received.error)
          ? received.error : "share_unavailable";
        correction(t(key));
        return;
      }
      const pending = readPhoto(received.file);
      received.file = null;
      received = null;
      await pending;
    } catch {
      clearToken();
      correction(t("share_unavailable"));
    } finally {
      if (received) received.file = null;
      received = null;
    }
  }
  dialog.addEventListener("cancel", (e) => {
    if (reading) e.preventDefault();
    else sharedPhoto = false;
  });

  // A URL fragment is never sent in an HTTP request. Encode UTF-8 for Malayalam names.
  const encode = (data) =>
    btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(data))))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  const decode = (value) =>
    JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(
          atob(value.replace(/-/g, "+").replace(/_/g, "/")),
          (c) => c.charCodeAt(0),
        ),
      ),
    );
  let caregiverDraft = null;
  function caregiver() {
    const host = $("#caregiver");
    host.innerHTML = `<div class="card caregiver-card"><h3>${esc(t("caregiver_title"))}</h3><p>${esc(t("caregiver_intro"))}</p>${button("caregiver-open", t("caregiver_open"))}<div id="caregiver-form"></div></div>`;
    $("#caregiver-open").onclick = () => {
      const state = getState();
      caregiverDraft = structuredClone({
        anchors: state.anchors,
        budget: weeklyBudget(state.budget, state.budgetPeriod),
        unit: state.unit,
      });
      renderCaregiver();
    };
  }
  function captureCaregiver() {
    if (!caregiverDraft) return;
    caregiverDraft.anchors.forEach((a, i) => {
      a.em = $(`#cg-em-${i}`).value.trim();
      a.name = $(`#cg-name-${i}`).value.trim();
      a.plural = $(`#cg-plural-${i}`).value.trim();
      a.ml = $(`#cg-ml-${i}`).value.trim();
      a.price = parseMoney($(`#cg-price-${i}`).value);
    });
    caregiverDraft.budget = parseMoney($("#cg-budget").value);
    caregiverDraft.unit = $("#cg-unit").value;
  }
  function renderCaregiver() {
    const form = $("#caregiver-form");
    form.innerHTML = `<div class="caregiver-fields" style="margin-top:18px">${caregiverDraft.anchors.map((a, i) => `<div class="cg-anchor"><label>${esc(t("icon"))}<input class="field emoji-input" id="cg-em-${i}" value="${esc(a.em)}" maxlength="8"></label><label>${esc(t("thing"))}<input class="field" id="cg-name-${i}" value="${esc(a.name)}" maxlength="50"></label><label>${esc(t("plural_name"))}<input class="field" id="cg-plural-${i}" value="${esc(a.plural || "")}" maxlength="60"></label><label>${esc(t("costs"))}<input class="field" inputmode="decimal" id="cg-price-${i}" value="${esc(a.price)}"></label><label>${esc(t("ml_name"))}<input class="field" id="cg-ml-${i}" value="${esc(a.ml || "")}" maxlength="70"></label>${button("cg-remove-" + i, t("remove"))}</div>`).join("")}</div><div class="row">${button("cg-add", t("add_another"))}</div><label class="lab" for="cg-budget">${esc(t("week_money"))}</label><input class="field" id="cg-budget" inputmode="decimal" value="${esc(caregiverDraft.budget)}"><label class="lab" for="cg-unit">${esc(t("caregiver_count_in"))}</label><select class="field" id="cg-unit">${caregiverDraft.anchors.map((a) => `<option value="${esc(a.id)}" ${a.id === caregiverDraft.unit ? "selected" : ""}>${esc(a.em + " " + (lang() === "ml" ? a.ml || a.name : a.name))}</option>`).join("")}</select><div class="row">${button("cg-make", t("caregiver_make"), true)}${button("cg-close", t("caregiver_close"))}</div><div id="cg-status" role="status"></div><div id="share-result"></div>`;
    caregiverDraft.anchors.forEach((_, i) => {
      $(`#cg-remove-${i}`).disabled = caregiverDraft.anchors.length <= 3;
      $(`#cg-remove-${i}`).onclick = () => {
        captureCaregiver();
        caregiverDraft.anchors.splice(i, 1);
        if (!caregiverDraft.anchors.some((a) => a.id === caregiverDraft.unit))
          caregiverDraft.unit = caregiverDraft.anchors[0].id;
        renderCaregiver();
      };
    });
    $("#cg-add").disabled = caregiverDraft.anchors.length >= 5;
    $("#cg-add").onclick = () => {
      captureCaregiver();
      caregiverDraft.anchors.push({
        id: "a" + Date.now().toString(36),
        em: "🛒",
        name: "",
        plural: "",
        ml: "",
        price: 0,
      });
      renderCaregiver();
    };
    $("#cg-close").onclick = () => {
      caregiverDraft = null;
      form.innerHTML = "";
    };
    $("#cg-make").onclick = async () => {
      captureCaregiver();
      const clean = validateSharedSettings(caregiverDraft);
      if (!clean) {
        $("#cg-status").textContent = t("save_invalid");
        return;
      }
      const url = new URL(window.location.href);
      url.hash = "setup=" + encode(clean);
      url.search = "";
      $("#share-result").innerHTML =
        `<div class="share-panel"><h4>${esc(t("share_title"))}</h4><p>${esc(t("share_info"))}</p><canvas id="share-qr" class="qr" aria-label="${esc(t("share_title"))}" role="img"></canvas><label class="lab" for="caregiver-link">${esc(t("copy"))}</label><textarea id="caregiver-link" class="share-link" readonly>${esc(url.href)}</textarea><div class="row">${button("cg-copy", t("copy"))}</div></div>`;
      try {
        await QRCode.toCanvas($("#share-qr"), url.href, {
          width: 280,
          margin: 2,
          errorCorrectionLevel: "L",
          color: { dark: "#22183f", light: "#ffffff" },
        });
      } catch {
        $("#share-qr").remove();
      }
      $("#cg-copy").onclick = async () => {
        try {
          await navigator.clipboard.writeText(url.href);
          toast(t("copied"));
        } catch {
          $("#caregiver-link").select();
          toast(t("copy_manual"));
        }
      };
    };
  }
  function sharedOffer() {
    const hash = window.location.hash;
    if (!hash.startsWith("#setup=")) return;
    let settings = null;
    try {
      if (hash.length > 12000) throw new Error("size");
      settings = validateSharedSettings(decode(hash.slice(7)));
    } catch {}
    if (!settings) {
      toast(t("bad_share"));
      history.replaceState(null, "", location.pathname + location.search);
      return;
    }
    $("#shared-offer").innerHTML =
      `<div class="card" role="dialog" aria-modal="true" aria-labelledby="share-heading"><h3 id="share-heading">${esc(t("use_shared"))}</h3><p class="muted" style="margin-top:12px">${esc(t("shared_detail"))}</p><div class="shared-items">${settings.anchors.map((a) => `<span>${esc(a.em + " " + (lang() === "ml" ? a.ml || a.name : a.name))} · ${esc(moneyText(a.price))}</span>`).join("")}</div><p>${esc(t("import_preview", { a: moneyText(settings.budget), n: settings.anchors.length }))}</p><div class="row">${button("shared-use", t("use"), true)}${button("shared-not", t("not_now"))}</div></div>`;
    document
      .querySelectorAll("header,main,nav")
      .forEach((el) => (el.inert = true));
    const dismiss = () => {
      $("#shared-offer").innerHTML = "";
      document
        .querySelectorAll("header,main,nav")
        .forEach((el) => (el.inert = false));
      history.replaceState(null, "", location.pathname + location.search);
      document.querySelector("main section:not([hidden]) h2")?.focus();
    };
    $("#shared-use").onclick = () => {
      applyShared(settings);
      dismiss();
      toast(t("saved"));
    };
    $("#shared-not").onclick = dismiss;
    $("#shared-offer").onkeydown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss();
      }
      if (event.key === "Tab") {
        event.preventDefault();
        (document.activeElement === $("#shared-use")
          ? $("#shared-not")
          : $("#shared-use")
        ).focus();
      }
    };
    $("#shared-not").focus();
  }
  function installCard() {
    $("#install-card").innerHTML =
      `<div class="card install-card"><h3>${esc(t("install_title"))}</h3><p>${esc(t("install_intro"))}</p><p class="muted" data-t="share_tip">${esc(t("share_tip"))}</p>${pendingInstall ? button("pwa-install", t("install"), true) : `<p class="muted">${esc(t("install_manual"))}</p>`}</div>`;
    if (pendingInstall)
      $("#pwa-install").onclick = async () => {
        await pendingInstall.prompt();
        await pendingInstall.userChoice;
        pendingInstall = null;
        installCard();
      };
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    pendingInstall = event;
    installCard();
  });
  window.addEventListener("appinstalled", () => {
    pendingInstall = null;
    toast(t("installed"));
    installCard();
  });
  function updateConnection() {
    const el = $("#connection");
    el.textContent = t(navigator.onLine ? "online" : "offline");
    el.classList.toggle("off", !navigator.onLine);
  }
  window.addEventListener("online", updateConnection);
  window.addEventListener("offline", () => {
    updateConnection();
    toast(t("offline_note"));
  });
  if ("serviceWorker" in navigator && import.meta.env.PROD) {
    window.addEventListener("load", () =>
      navigator.serviceWorker.register("/sw.js").catch(() => {}),
    );
  }
  const refresh = () => {
    updateConnection();
    caregiver();
    installCard();
  };
  refresh();
  sharedOffer();
  void sharedScreenshot();
  window.addEventListener("hashchange", sharedOffer);
  return { refresh };
}
