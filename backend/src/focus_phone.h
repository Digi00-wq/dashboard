#pragma once

// Fokus-Schutz on the iPhone (HomeCollect, ios/HomeCollect/Focus): the phone's group names and
// usage levels, and the daily limits the assistant hub sets per group. web.cpp routes:
//   PUT /api/focus/phone  (iPhone, device key)  {"groups":[name..], "usage":[{date,label,minutes}..]}
//   GET /api/focus/phone  (iPhone or hub)       -> {"groups","limits","usage","limitsUpdated","reason"}
//   PUT /api/focus/limits (hub, HUB_APPROVAL_TOKEN) {"limits":{"Social":60,..}, "reason", "by",
//        "replace"?} -> changes only the named groups (0 = remove), logged in "limitLog"
//   PUT /api/focus/release (hub) {"reason"} -> group changes waiting for midnight apply now
// The phone also reports every group change ("changes": [{t,group,action,added,removed,
// addedNames,removedNames}] - names = labels from its tracked apps list), kept
// as a log of the last 50 (so the assistant sees when apps are taken out of a group).
// Usage comes from Screen Time threshold events, so `minutes` is a level reached (15, 30, 60, ...),
// the highest one per day + label is kept, 21 days. Stored in DATA_DIR/focus_phone.json (0600).
// Thread safe (web thread only today, but cheap to lock).

#include "auth.h" // write_private_file

#include <nlohmann/json.hpp>

#include <algorithm>
#include <chrono>
#include <ctime>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <mutex>
#include <regex>
#include <set>
#include <string>

class FocusPhone {
public:
  static constexpr int kKeepDays = 21;

  void open(std::filesystem::path file) {
    std::lock_guard lock(m_);
    file_ = std::move(file);
    std::ifstream f(file_);
    if (!f) return;
    auto j = nlohmann::json::parse(f, nullptr, false);
    if (j.is_object()) doc_ = j;
  }

  nlohmann::json get() {
    std::lock_guard lock(m_);
    nlohmann::json out = doc_;
    for (const char *k : {"groups", "usage"})
      if (!out.contains(k)) out[k] = nlohmann::json::array();
    if (!out.contains("limits")) out["limits"] = nlohmann::json::object();
    return out;
  }

  // From the phone. Unknown keys ignored; bad entries skipped.
  bool update_from_phone(const nlohmann::json &j, std::string &err) {
    std::lock_guard lock(m_);
    if (j.contains("groups")) {
      if (!j["groups"].is_array() || j["groups"].size() > 30) return fail(err, "groups");
      nlohmann::json g = nlohmann::json::array();
      for (auto &n : j["groups"])
        if (n.is_string() && valid_name(n.get<std::string>())) g.push_back(n);
      doc_["groups"] = g;
    }
    if (j.contains("usage")) {
      if (!j["usage"].is_array() || j["usage"].size() > 2000) return fail(err, "usage");
      if (!doc_.contains("usage") || !doc_["usage"].is_array()) doc_["usage"] = nlohmann::json::array();
      auto &usage = doc_["usage"];
      static const std::regex date_re(R"(\d{4}-\d{2}-\d{2})");
      for (auto &u : j["usage"]) {
        if (!u.is_object()) continue;
        std::string date = u.value("date", ""), label = u.value("label", "");
        int minutes = u.contains("minutes") && u["minutes"].is_number_integer() ? u["minutes"].get<int>() : -1;
        if (!std::regex_match(date, date_re) || !valid_name(label) || minutes < 0 || minutes > 1440) continue;
        bool found = false;
        for (auto &e : usage)
          if (e.value("date", "") == date && e.value("label", "") == label) {
            if (minutes > e.value("minutes", 0)) e["minutes"] = minutes;
            found = true;
            break;
          }
        if (!found) usage.push_back({{"date", date}, {"label", label}, {"minutes", minutes}});
      }
      prune();
    }
    if (j.contains("changes")) {
      if (!j["changes"].is_array() || j["changes"].size() > 50) return fail(err, "changes");
      if (!doc_.contains("changes") || !doc_["changes"].is_array()) doc_["changes"] = nlohmann::json::array();
      auto &log = doc_["changes"];
      for (auto &c : j["changes"]) {
        if (!c.is_object() || !c.contains("t") || !c["t"].is_number_integer()) continue;
        std::string group = c.value("group", ""), action = c.value("action", "");
        if (!valid_name(group) || !valid_name(action)) continue;
        int64_t t = c["t"].get<int64_t>();
        bool dup = false;
        for (auto &e : log)
          if (e.value("t", int64_t{0}) == t && e.value("group", "") == group) dup = true;
        if (dup) continue;
        auto num = [&](const char *k) {
          return c.contains(k) && c[k].is_number_integer() ? std::clamp(c[k].get<int>(), 0, 10000) : 0;
        };
        auto names = [&](const char *k) {
          nlohmann::json out = nlohmann::json::array();
          if (c.contains(k) && c[k].is_array())
            for (auto &n : c[k])
              if (n.is_string() && valid_name(n.get<std::string>()) && out.size() < 20) out.push_back(n);
          return out;
        };
        log.push_back({{"t", t}, {"group", group}, {"action", action},
                       {"added", num("added")}, {"removed", num("removed")},
                       {"addedNames", names("addedNames")}, {"removedNames", names("removedNames")}});
      }
      while (log.size() > 50) log.erase(log.begin());
    }
    doc_["phoneUpdated"] = now_ms();
    return save(err);
  }

  // From the hub: lets waiting group changes apply now (the phone compares with its pending time).
  bool release(const nlohmann::json &j, std::string &err) {
    std::lock_guard lock(m_);
    std::string reason = j.value("reason", "");
    if (reason.size() > 300) return fail(err, "reason too long");
    doc_["releaseAt"] = now_ms();
    doc_["releaseReason"] = reason;
    return save(err);
  }

  // From the hub. Default: only the named groups change (0 = no limit for it), the others stay;
  // "replace": true = the given set replaces all limits. No policy bounds (the assistant decides),
  // only sanity: 0..100000 min. Every change is logged in "limitLog" (last 300):
  // {t, group, old (null = none), new (0 = none), reason, by}.
  bool set_limits(const nlohmann::json &j, std::string &err) {
    std::lock_guard lock(m_);
    if (!j.contains("limits") || !j["limits"].is_object() || j["limits"].size() > 30) return fail(err, "limits");
    std::string reason = j.value("reason", ""), by = j.value("by", "");
    if (reason.size() > 300 || by.size() > 40) return fail(err, "reason/by too long");
    nlohmann::json old = doc_.contains("limits") && doc_["limits"].is_object() ? doc_["limits"]
                                                                                 : nlohmann::json::object();
    nlohmann::json limits = j.value("replace", false) ? nlohmann::json::object() : old;
    for (auto &[name, v] : j["limits"].items()) {
      if (!valid_name(name) || !v.is_number_integer()) return fail(err, "limit " + name);
      int m = v.get<int>();
      if (m < 0 || m > 100000) return fail(err, "minutes " + name);
      if (m > 0) limits[name] = m;
      else limits.erase(name);
    }
    if (!doc_.contains("limitLog") || !doc_["limitLog"].is_array()) doc_["limitLog"] = nlohmann::json::array();
    auto &log = doc_["limitLog"];
    int64_t t = now_ms();
    std::set<std::string> names;
    for (auto &[k, v] : old.items()) names.insert(k);
    for (auto &[k, v] : limits.items()) names.insert(k);
    for (auto &g : names) {
      nlohmann::json o = old.contains(g) ? old[g] : nlohmann::json(nullptr);
      int n = limits.contains(g) ? limits[g].get<int>() : 0;
      if (!o.is_null() && o.get<int>() == n) continue;
      if (o.is_null() && n == 0) continue;
      log.push_back({{"t", t}, {"group", g}, {"old", o}, {"new", n}, {"reason", reason}, {"by", by}});
    }
    while (log.size() > 300) log.erase(log.begin());
    doc_["limits"] = limits;
    doc_["reason"] = reason;
    doc_["limitsUpdated"] = t;
    return save(err);
  }

private:
  static bool fail(std::string &err, const std::string &what) {
    err = "invalid " + what;
    return false;
  }
  static bool valid_name(const std::string &s) {
    return !s.empty() && s.size() <= 40 && s.find_first_of("\r\n\t") == std::string::npos;
  }
  static int64_t now_ms() {
    return std::chrono::duration_cast<std::chrono::milliseconds>(
               std::chrono::system_clock::now().time_since_epoch())
        .count();
  }
  // Drops usage older than kKeepDays (dates compare as strings).
  void prune() {
    std::time_t t = std::time(nullptr) - kKeepDays * 86400;
    char buf[11];
    std::strftime(buf, sizeof buf, "%Y-%m-%d", std::localtime(&t));
    nlohmann::json kept = nlohmann::json::array();
    for (auto &e : doc_["usage"])
      if (e.value("date", "") >= std::string(buf)) kept.push_back(e);
    doc_["usage"] = kept;
  }
  bool save(std::string &err) {
    if (file_.empty()) return true;
    if (!auth::write_private_file(file_, doc_.dump(), err)) {
      std::cerr << "[Focus] cannot save: " << err << "\n";
      return false;
    }
    return true;
  }

  std::mutex m_;
  std::filesystem::path file_;
  nlohmann::json doc_ = nlohmann::json::object();
};
