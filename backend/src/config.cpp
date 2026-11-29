// Reads Config from environment variables (see config.h and .env.example).

#include "config.h"

#include <cctype>

#include <algorithm>
#include <cstdlib>
#include <iostream>
#include <sstream>

namespace {

// Env var or fallback.
std::string env(const char *name, const std::string &fallback = "") {
  const char *v = std::getenv(name);
  return (v && *v) ? std::string(v) : fallback;
}

// Env var as int or fallback.
int env_int(const char *name, int fallback) {
  const char *v = std::getenv(name);
  if (!v || !*v) return fallback;
  try {
    return std::stoi(v);
  } catch (...) {
    return fallback;
  }
}

// "a, b,c" -> {a, b, c}.
std::vector<std::string> split_list(const std::string &s) {
  std::vector<std::string> out;
  std::stringstream ss(s);
  std::string item;
  while (std::getline(ss, item, ',')) {
    auto b = item.find_first_not_of(" \t");
    auto e = item.find_last_not_of(" \t");
    if (b != std::string::npos) out.push_back(item.substr(b, e - b + 1));
  }
  return out;
}

} // namespace

// All settings. Add new env vars here + config.h + .env.example.
Config Config::from_env() {
  Config c;
  c.port = env_int("PORT", c.port);
  c.bind_address = env("BIND_ADDRESS", c.bind_address);
  c.static_dir = env("STATIC_DIR", "");
  c.poll_interval_s = std::max(2, env_int("POLL_INTERVAL", c.poll_interval_s));
  c.server_poll_interval_s =
      std::max(1, env_int("SERVER_POLL_INTERVAL", c.server_poll_interval_s));
  c.disk_path = env("DISK_PATH", c.disk_path);
  c.data_dir = env("DATA_DIR", c.data_dir);
  c.cookie_secure = env("COOKIE_SECURE") == "1";
  c.trust_proxy = env("TRUST_PROXY") == "1";
  c.session_days = std::clamp(env_int("SESSION_DAYS", c.session_days), 1, 365);

  c.ha_url = env("HA_URL");
  while (!c.ha_url.empty() && c.ha_url.back() == '/') c.ha_url.pop_back();
  c.ha_token = env("HA_TOKEN");

  c.presence_entity = env("HA_PRESENCE_ENTITY");
  c.lux_entity = env("HA_LUX_ENTITY");
  c.lux_threshold = env_int("HA_LUX_THRESHOLD", c.lux_threshold);
  c.light_entities = split_list(env("HA_LIGHT_ENTITIES"));
  c.weather_entity = env("HA_WEATHER_ENTITY");
  c.steps_entity = env("HA_STEPS_ENTITY");
  c.heart_rate_entity = env("HA_HEART_RATE_ENTITY");
  c.battery_entity = env("HA_BATTERY_ENTITY");
  c.todo_entities = split_list(env("HA_TODO_ENTITIES"));
  for (auto &e : split_list(env("HA_TODO_ENTITY"))) // older single-list name
    c.todo_entities.push_back(e);
  c.alarm_entity = env("HA_ALARM_ENTITY");
  c.sleep_prefix = env("HA_SLEEP_PREFIX");
  c.wan_entity = env("HA_WAN_ENTITY");
  c.download_entity = env("HA_DOWNLOAD_ENTITY");
  c.upload_entity = env("HA_UPLOAD_ENTITY");
  c.media_entities = split_list(env("HA_MEDIA_ENTITIES"));
  {
    // "Name=uri;Name=uri" (';' because names may contain commas)
    std::string favs = env("MEDIA_FAVORITES",
                           "Fokus/Lofi Beats=spotify:playlist:37i9dQZF1DWWQRwui0ExPn;"
                           "Fokus/Lofi Girl=spotify:playlist:0vvXsWCC9xrXsKd4FyS8kM;"
                           "Fokus/Deep Focus=spotify:playlist:37i9dQZF1DWZeKCadgRdKQ;"
                           "Fokus/Peaceful Piano=spotify:playlist:37i9dQZF1DX4sWSpwq3LiO;"
                           "Fokus/Brain Food=spotify:playlist:37i9dQZF1DWXLeA8Omikj7");
    std::stringstream ss(favs);
    std::string item;
    while (std::getline(ss, item, ';')) {
      auto eq = item.find('=');
      if (eq == std::string::npos) continue;
      std::string name = item.substr(0, eq), uri = item.substr(eq + 1);
      auto trim = [](std::string &x) {
        x.erase(0, x.find_first_not_of(" \t"));
        x.erase(x.find_last_not_of(" \t") + 1);
      };
      trim(name);
      trim(uri);
      std::string group;
      if (auto slash = name.find('/'); slash != std::string::npos) {
        group = name.substr(0, slash);
        name = name.substr(slash + 1);
        trim(group);
        trim(name);
      }
      if (!name.empty() && uri.rfind("spotify:", 0) == 0) c.media_favorites.push_back({group, name, uri});
    }
  }
  c.todoist_token = env("TODOIST_API_TOKEN");
  c.pve_url = env("PVE_URL");
  while (!c.pve_url.empty() && c.pve_url.back() == '/') c.pve_url.pop_back();
  c.pve_token = env("PVE_TOKEN");
  c.alexa_entity = env("HA_ALEXA_ENTITY");
  c.alexa_notify = env("HA_ALEXA_NOTIFY");
  if (c.alexa_notify.rfind("notify.", 0) == 0) c.alexa_notify.erase(0, 7);
  c.voice_user = env("VOICE_USER");
  c.briefing_delay_min = env_int("BRIEFING_DELAY_MIN", c.briefing_delay_min);
  c.wake_light_min = std::clamp(env_int("WAKE_LIGHT_MIN", c.wake_light_min), 0, 60);
  c.collect_dashboard_user = env("COLLECT_DASHBOARD_USER");
  c.collect_to_ha = env("HA_COLLECT_PUBLISH", "1") != "0";
  c.notify_target = env("HA_NOTIFY_TARGET");
  if (c.notify_target.rfind("notify.", 0) == 0) c.notify_target.erase(0, 7);
  c.owner_user = env("OWNER_USER");
  c.focus_entity = env("HA_FOCUS_ENTITY");
  c.homework_calendar = env("HA_HOMEWORK_CALENDAR");
  for (const auto &item : split_list(env("BRIEFING_CALENDARS"))) {
    auto eq = item.find('=');
    std::string ent = item.substr(0, eq), label = eq == std::string::npos ? "" : item.substr(eq + 1);
    if (ent.rfind("calendar.", 0) == 0) c.briefing_calendars.emplace_back(ent, label);
  }
  c.hub_feed_token = env("HUB_FEED_TOKEN");
  // "mon,tue" -> {1, 2}; unknown names are ignored. Default: Mon-Fri.
  {
    static const char *names[] = {"sun", "mon", "tue", "wed", "thu", "fri", "sat"};
    for (std::string d : split_list(env("SCHOOL_DAYS", "mon,tue,wed,thu,fri"))) {
      for (auto &ch : d) ch = char(std::tolower((unsigned char)ch));
      for (int i = 0; i < 7; ++i)
        if (d.rfind(names[i], 0) == 0) c.school_days.push_back(i);
    }
  }
  c.shopping_entity = env("HA_SHOPPING_LIST", c.shopping_entity);
  c.backup_dir = env("BACKUP_DIR");
  c.backup_keep = std::clamp(env_int("BACKUP_KEEP", c.backup_keep), 1, 365);
  c.backup_hour = std::clamp(env_int("BACKUP_HOUR", c.backup_hour), 0, 23);
  c.claude_bridge_url = env("CLAUDE_BRIDGE_URL");
  while (!c.claude_bridge_url.empty() && c.claude_bridge_url.back() == '/')
    c.claude_bridge_url.pop_back();
  c.claude_bridge_token = env("CLAUDE_BRIDGE_TOKEN");
  c.hub_approval_token = env("HUB_APPROVAL_TOKEN");
  if (!c.hub_approval_token.empty() && c.hub_approval_token.size() < 32) {
    std::cerr << "[Config] HUB_APPROVAL_TOKEN shorter than 32 chars - approvals disabled\n";
    c.hub_approval_token.clear();
  }
  return c;
}
