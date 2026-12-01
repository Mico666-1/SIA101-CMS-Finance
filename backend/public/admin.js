(function () {
  const TOKEN_KEY = "idsc_admin_token";
  const USER_KEY = "idsc_admin_user";

  let editingStudentId = null;
  let studentsCache = [];

  const el = {
    staffBar: document.getElementById("staffBar"),
    staffLabel: document.getElementById("staffLabel"),
    logoutBtn: document.getElementById("logoutBtn"),
    loginSection: document.getElementById("loginSection"),
    dashboardSection: document.getElementById("dashboardSection"),
    loginForm: document.getElementById("loginForm"),
    loginEmail: document.getElementById("loginEmail"),
    loginPassword: document.getElementById("loginPassword"),
    tabStudents: document.getElementById("tabStudents"),
    tabPayments: document.getElementById("tabPayments"),
    studentsTab: document.getElementById("studentsTab"),
    paymentsTab: document.getElementById("paymentsTab"),
    studentFormTitle: document.getElementById("studentFormTitle"),
    studentForm: document.getElementById("studentForm"),
    studentIdInput: document.getElementById("studentIdInput"),
    programInput: document.getElementById("programInput"),
    studentNameInput: document.getElementById("studentNameInput"),
    termInput: document.getElementById("termInput"),
    feesJsonInput: document.getElementById("feesJsonInput"),
    dueJsonInput: document.getElementById("dueJsonInput"),
    saveStudentBtn: document.getElementById("saveStudentBtn"),
    resetStudentFormBtn: document.getElementById("resetStudentFormBtn"),
    studentSearchInput: document.getElementById("studentSearchInput"),
    refreshStudentsBtn: document.getElementById("refreshStudentsBtn"),
    studentsTableBody: document.getElementById("studentsTableBody"),
    paymentStatusFilter: document.getElementById("paymentStatusFilter"),
    paymentStudentFilter: document.getElementById("paymentStudentFilter"),
    refreshPaymentsBtn: document.getElementById("refreshPaymentsBtn"),
    paymentsTableBody: document.getElementById("paymentsTableBody"),
    toast: document.getElementById("toast"),
  };

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.style.display = "none";
    }, 3200);
  }

  function getToken() {
    return sessionStorage.getItem(TOKEN_KEY) || "";
  }

  function setSession(token, user) {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    if (user) sessionStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearSession() {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  }

  function formatPeso(amount) {
    return "₱" + Number(amount || 0).toLocaleString("en-PH", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function escapeHtml(value) {
    return String(value === undefined || value === null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function apiFetch(url, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    const token = getToken();
    if (token) {
      headers.Authorization = "Bearer " + token;
    }
    if (options.body && !(options.body instanceof FormData) && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    const res = await fetch(url, Object.assign({}, options, { headers }));
    if (res.status === 401) {
      clearSession();
      showAuthView();
      throw new Error("Session expired. Please sign in again.");
    }

    const data = await res.json().catch(function () {
      return {};
    });

    if (!res.ok) {
      throw new Error(data.error || "Request failed (" + res.status + ").");
    }
    return data;
  }

  function showAuthView() {
    el.loginSection.classList.remove("hidden");
    el.dashboardSection.classList.add("hidden");
    el.staffBar.classList.add("hidden");
  }

  function showDashboardView(user) {
    el.loginSection.classList.add("hidden");
    el.dashboardSection.classList.remove("hidden");
    el.staffBar.classList.remove("hidden");
    el.staffLabel.textContent = (user.name || user.email) + " (" + user.role + ")";
  }

  function switchTab(tabName) {
    const isStudents = tabName === "students";
    el.tabStudents.classList.toggle("active", isStudents);
    el.tabPayments.classList.toggle("active", !isStudents);
    el.studentsTab.classList.toggle("hidden", !isStudents);
    el.paymentsTab.classList.toggle("hidden", isStudents);
    if (isStudents) {
      loadStudents();
    } else {
      loadPayments();
    }
  }

  function resetStudentForm() {
    editingStudentId = null;
    el.studentFormTitle.textContent = "Create Student Finance Account";
    el.studentIdInput.disabled = false;
    el.studentIdInput.value = "";
    el.programInput.value = "BSIT";
    el.studentNameInput.value = "";
    el.termInput.value = "1st Semester · A.Y. 2026-2027";
    el.feesJsonInput.value = '[{"name":"Tuition","amount":30000},{"name":"Miscellaneous","amount":5000}]';
    el.dueJsonInput.value = '[{"label":"Down payment","date":"2026-12-15","amount":10000}]';
    el.saveStudentBtn.textContent = "Create Student Account";
  }

  function startEditStudent(studentId) {
    const found = studentsCache.find(function (s) {
      return s.studentId === studentId;
    });
    if (!found) return;

    editingStudentId = found.studentId;
    el.studentFormTitle.textContent = "Edit Student Account (" + found.studentId + ")";
    el.studentIdInput.value = found.studentId;
    el.studentIdInput.disabled = true;
    el.programInput.value = found.program || "BSIT";
    el.studentNameInput.value = found.studentName || "";
    el.termInput.value = found.term || "";
    el.feesJsonInput.value = JSON.stringify(found.fees || [], null, 2);
    el.dueJsonInput.value = JSON.stringify(found.due || [], null, 2);
    el.saveStudentBtn.textContent = "Update Student Account";
  }

  function renderStudents(list) {
    if (!list.length) {
      el.studentsTableBody.innerHTML = '<tr><td colspan="4" class="muted">No student accounts found.</td></tr>';
      return;
    }

    el.studentsTableBody.innerHTML = list
      .map(function (s) {
        const sum = s.summary || {};
        return (
          "<tr>" +
          "<td><strong>" + escapeHtml(s.studentId) + "</strong><br><span>" + escapeHtml(s.studentName) + '</span> <span class="muted">(' + escapeHtml(s.program) + ")</span></td>" +
          "<td>" + escapeHtml(s.term) + "</td>" +
          "<td>Fees: " + formatPeso(sum.totalFees) + "<br>Paid: " + formatPeso(sum.totalPaid) + "<br><strong>Bal: " + formatPeso(sum.balance) + "</strong></td>" +
          '<td><button class="btn btn-sm edit-student-btn" data-id="' + escapeHtml(s.studentId) + '" type="button">Edit</button></td>' +
          "</tr>"
        );
      })
      .join("");

    el.studentsTableBody.querySelectorAll(".edit-student-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        startEditStudent(btn.getAttribute("data-id"));
      });
    });
  }

  async function loadStudents() {
    try {
      const q = encodeURIComponent(el.studentSearchInput.value.trim());
      const data = await apiFetch("/api/finance/admin/students" + (q ? "?search=" + q : ""));
      studentsCache = data.students || [];
      renderStudents(studentsCache);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function openReceiptInTab(paymentId) {
    try {
      const token = getToken();
      const res = await fetch("/api/finance/admin/receipts/" + encodeURIComponent(paymentId), {
        headers: token ? { Authorization: "Bearer " + token } : {},
      });
      if (!res.ok) {
        const errData = await res.json().catch(function () {
          return {};
        });
        throw new Error(errData.error || "Unable to load receipt.");
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, "_blank", "noopener");
      setTimeout(function () {
        URL.revokeObjectURL(blobUrl);
      }, 60000);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function updatePaymentStatus(paymentId, status) {
    try {
      const remarks = window.prompt("Optional note/remarks for " + status + ":", "") ?? undefined;
      await apiFetch("/api/finance/admin/payments/" + encodeURIComponent(paymentId) + "/status", {
        method: "PATCH",
        body: JSON.stringify({ status, remarks }),
      });
      showToast("Payment marked as " + status + ".");
      await loadPayments();
    } catch (err) {
      showToast(err.message);
    }
  }

  function renderPayments(list) {
    if (!list.length) {
      el.paymentsTableBody.innerHTML = '<tr><td colspan="7" class="muted">No payment records found.</td></tr>';
      return;
    }

    el.paymentsTableBody.innerHTML = list
      .map(function (p) {
        const receiptCell = p.hasReceipt
          ? '<button class="btn btn-sm view-receipt-btn" data-id="' + escapeHtml(p.id) + '" type="button">View Receipt</button>'
          : '<span class="muted">None</span>';

        return (
          "<tr>" +
          "<td>" + escapeHtml(p.date) + "<br><span class=\"muted\">" + escapeHtml(p.ref) + "</span></td>" +
          "<td><strong>" + escapeHtml(p.studentId) + "</strong><br><span class=\"muted\">" + escapeHtml(p.studentName) + "</span></td>" +
          "<td>" + escapeHtml(p.method) + "<br><span class=\"muted\">" + escapeHtml(p.desc) + "</span></td>" +
          "<td><strong>" + formatPeso(p.amount) + "</strong></td>" +
          '<td><span class="status-pill status-' + escapeHtml(p.status) + '">' + escapeHtml(p.status) + "</span></td>" +
          "<td>" + receiptCell + "</td>" +
          '<td><div class="actions-cell">' +
          '<button class="btn btn-sm btn-ok approve-btn" data-id="' + escapeHtml(p.id) + '" type="button">Approve</button>' +
          '<button class="btn btn-sm btn-bad reject-btn" data-id="' + escapeHtml(p.id) + '" type="button">Reject</button>' +
          "</div></td>" +
          "</tr>"
        );
      })
      .join("");

    el.paymentsTableBody.querySelectorAll(".view-receipt-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openReceiptInTab(btn.getAttribute("data-id"));
      });
    });

    el.paymentsTableBody.querySelectorAll(".approve-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        updatePaymentStatus(btn.getAttribute("data-id"), "Paid");
      });
    });

    el.paymentsTableBody.querySelectorAll(".reject-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        updatePaymentStatus(btn.getAttribute("data-id"), "Rejected");
      });
    });
  }

  async function loadPayments() {
    try {
      const params = new URLSearchParams();
      const status = el.paymentStatusFilter.value;
      const studentId = el.paymentStudentFilter.value.trim();
      if (status) params.set("status", status);
      if (studentId) params.set("studentId", studentId);

      const data = await apiFetch("/api/finance/admin/payments?" + params.toString());
      renderPayments(data.payments || []);
    } catch (err) {
      showToast(err.message);
    }
  }

  /* ---------- Event Listeners ---------- */
  el.loginForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    try {
      const data = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: el.loginEmail.value.trim(),
          password: el.loginPassword.value,
        }),
      });
      setSession(data.token, data.user);
      showDashboardView(data.user);
      showToast("Signed in as " + data.user.name);
      await loadStudents();
    } catch (err) {
      showToast(err.message);
    }
  });

  el.logoutBtn.addEventListener("click", function () {
    clearSession();
    showAuthView();
    showToast("Signed out.");
  });

  el.tabStudents.addEventListener("click", function () {
    switchTab("students");
  });

  el.tabPayments.addEventListener("click", function () {
    switchTab("payments");
  });

  el.resetStudentFormBtn.addEventListener("click", resetStudentForm);

  el.studentForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    let fees;
    let due;
    try {
      fees = JSON.parse(el.feesJsonInput.value || "[]");
      due = JSON.parse(el.dueJsonInput.value || "[]");
    } catch (err) {
      showToast("Fees or Due Dates must be valid JSON arrays.");
      return;
    }

    try {
      if (editingStudentId) {
        await apiFetch("/api/finance/admin/students/" + encodeURIComponent(editingStudentId), {
          method: "PATCH",
          body: JSON.stringify({
            studentName: el.studentNameInput.value.trim(),
            program: el.programInput.value.trim(),
            term: el.termInput.value.trim(),
            fees,
            due,
          }),
        });
        showToast("Updated student " + editingStudentId);
      } else {
        await apiFetch("/api/finance/admin/students", {
          method: "POST",
          body: JSON.stringify({
            studentId: el.studentIdInput.value.trim(),
            studentName: el.studentNameInput.value.trim(),
            program: el.programInput.value.trim(),
            term: el.termInput.value.trim(),
            fees,
            due,
          }),
        });
        showToast("Created student account.");
      }
      resetStudentForm();
      await loadStudents();
    } catch (err) {
      showToast(err.message);
    }
  });

  el.refreshStudentsBtn.addEventListener("click", loadStudents);
  el.studentSearchInput.addEventListener("input", function () {
    loadStudents();
  });

  el.refreshPaymentsBtn.addEventListener("click", loadPayments);
  el.paymentStatusFilter.addEventListener("change", loadPayments);
  el.paymentStudentFilter.addEventListener("input", function () {
    loadPayments();
  });

  /* ---------- Boot ---------- */
  (async function boot() {
    resetStudentForm();
    if (!getToken()) {
      showAuthView();
      return;
    }
    try {
      const me = await apiFetch("/api/auth/me");
      showDashboardView(me.user);
      await loadStudents();
    } catch (err) {
      showAuthView();
    }
  })();
})();