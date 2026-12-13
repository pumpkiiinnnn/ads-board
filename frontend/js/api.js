// Слой работы с сервером: все запросы fetch собраны здесь.
(function () {
  const TOKEN_KEY = "ads_token";

  class ApiError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }

  const storage = {
    get() { try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; } },
    set(v) { try { localStorage.setItem(TOKEN_KEY, v); } catch (e) { /* приватный режим */ } },
    clear() { try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ } }
  };

  // FastAPI присылает detail строкой (403, 404, 409) или списком (422)
  function readDetail(data, status) {
    if (data && typeof data.detail === "string") return data.detail;
    if (data && Array.isArray(data.detail)) {
      return data.detail.map(function (d) {
        const field = Array.isArray(d.loc) ? d.loc[d.loc.length - 1] : "";
        return field ? field + ": " + d.msg : d.msg;
      }).join("; ");
    }
    if (status >= 500) return "Ошибка на сервере. Попробуйте позже.";
    return "Не удалось выполнить запрос (код " + status + ")";
  }

  async function request(path, options) {
    options = options || {};
    const headers = { "Accept": "application/json" };
    const token = storage.get();
    if (token) headers["Authorization"] = "Bearer " + token;
    const init = { method: options.method || "GET", headers: headers };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }

    let response;
    try {
      response = await fetch(window.APP_CONFIG.API_BASE + path, init);
    } catch (e) {
      // fetch бросает TypeError, если сервер недоступен или запрещён CORS
      throw new ApiError(0, "Нет связи с сервером. Проверьте подключение и попробуйте снова.");
    }

    if (response.status === 204) return null;

    let data = null;
    try { data = await response.json(); } catch (e) { /* пустое тело */ }

    if (!response.ok) {
      if (response.status === 401 && token && !options.silent401) {
        storage.clear();
        window.dispatchEvent(new CustomEvent("auth:expired"));
      }
      throw new ApiError(response.status, readDetail(data, response.status));
    }
    return data;
  }

  function qs(params) {
    const p = new URLSearchParams();
    Object.keys(params).forEach(function (k) {
      const v = params[k];
      if (v !== undefined && v !== null && String(v).trim() !== "") p.set(k, String(v).trim());
    });
    const s = p.toString();
    return s ? "?" + s : "";
  }

  window.Api = {
    ApiError: ApiError,
    hasToken: function () { return !!storage.get(); },
    logout: function () { storage.clear(); },

    register: function (name, email, password) {
      return request("/api/auth/register", { method: "POST", body: { name: name, email: email, password: password } });
    },
    login: async function (email, password) {
      const data = await request("/api/auth/login", { method: "POST", body: { email: email, password: password }, silent401: true });
      storage.set(data.access_token);
    },
    me: function () { return request("/api/me"); },
    myAds: function () { return request("/api/me/ads"); },
    myFavorites: function () { return request("/api/me/favorites"); },

    categories: function () { return request("/api/categories"); },
    ads: function (params) { return request("/api/ads" + qs(params || {})); },
    ad: function (id) { return request("/api/ads/" + id); },
    createAd: function (body) { return request("/api/ads", { method: "POST", body: body }); },
    updateAd: function (id, body) { return request("/api/ads/" + id, { method: "PUT", body: body }); },
    deleteAd: function (id) { return request("/api/ads/" + id, { method: "DELETE" }); },
    addFavorite: function (id) { return request("/api/ads/" + id + "/favorite", { method: "POST" }); },
    removeFavorite: function (id) { return request("/api/ads/" + id + "/favorite", { method: "DELETE" }); }
  };
})();
