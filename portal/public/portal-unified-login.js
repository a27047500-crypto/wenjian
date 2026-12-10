(function () {
  "use strict";

  if (!window.UnifiedLogin) return;
  window.UnifiedLogin.auto({
    root: "#auth-overlay",
    form: "#auth-form",
    username: "#auth-username",
    password: "#auth-password",
    submit: "#auth-submit",
    error: "#auth-error",
    hideWhenAuthenticated: false,
  });
})();
