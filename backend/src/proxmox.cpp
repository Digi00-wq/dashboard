// Proxmox VE reader (see proxmox.h). One GET /cluster/resources gives nodes, guests and
// storages; GET /cluster/tasks gives the newest vzdump (backup) job.

#include "proxmox.h"

#include <algorithm>
#include <iostream>
#include <optional>
#include <nlohmann/json.hpp>

namespace dash = dashboard_backend;
using json = nlohmann::json;

Proxmox::Proxmox(const Config &cfg) : cfg_(cfg) {
  http_.set_insecure(true); // Proxmox uses a self-signed certificate on the LAN
}

void Proxmox::fill(dash::Homelab &out, std::vector<std::string> &errors) {
  if (!cfg_.pve_enabled()) return;
  auto now = std::chrono::steady_clock::now();
  if (now >= next_) {
    next_ = now + std::chrono::seconds(30);
    if (refresh(errors)) last_error_.clear();
  }
  if (now >= next_backup_) {
    next_backup_ = now + std::chrono::minutes(5);
    refresh_backup(errors);
  }
  if (!last_error_.empty()) errors.push_back(last_error_);
  out = cache_;
}

namespace {
uint64_t u64(const json &j, const char *k) {
  auto it = j.find(k);
  return it != j.end() && it->is_number() ? it->get<uint64_t>() : 0;
}
float f32(const json &j, const char *k) {
  auto it = j.find(k);
  return it != j.end() && it->is_number() ? it->get<float>() : 0.0f;
}
std::string str(const json &j, const char *k) {
  auto it = j.find(k);
  return it != j.end() && it->is_string() ? it->get<std::string>() : "";
}
} // namespace

bool Proxmox::refresh(std::vector<std::string> &) {
  auto res = http_.get(cfg_.pve_url + "/api2/json/cluster/resources",
                       {"Authorization: PVEAPIToken=" + cfg_.pve_token});
  if (!res.ok()) {
    last_error_ = "proxmox: " + (res.status ? "HTTP " + std::to_string(res.status) : res.error);
    return false;
  }
  json data;
  try {
    data = json::parse(res.body).at("data");
  } catch (const std::exception &) {
    last_error_ = "proxmox: unexpected response";
    return false;
  }
  auto backup = cache_.has_last_backup() ? std::optional<dash::PveBackup>(cache_.last_backup())
                                         : std::nullopt;
  cache_.Clear();
  if (backup) *cache_.mutable_last_backup() = *backup;

  for (const auto &r : data) {
    std::string type = str(r, "type");
    if (type == "node") {
      auto *n = cache_.add_nodes();
      n->set_name(str(r, "node"));
      n->set_online(str(r, "status") == "online");
      n->set_cpu(f32(r, "cpu"));
      n->set_mem_used(u64(r, "mem"));
      n->set_mem_total(u64(r, "maxmem"));
      n->set_disk_used(u64(r, "disk"));
      n->set_disk_total(u64(r, "maxdisk"));
      n->set_uptime_seconds(u64(r, "uptime"));
    } else if (type == "qemu" || type == "lxc") {
      if (r.value("template", 0) == 1) continue;
      auto *g = cache_.add_guests();
      g->set_vmid(static_cast<uint32_t>(u64(r, "vmid")));
      g->set_name(str(r, "name"));
      g->set_node(str(r, "node"));
      g->set_type(type);
      g->set_status(str(r, "status"));
      g->set_cpu(f32(r, "cpu"));
      g->set_mem_used(u64(r, "mem"));
      g->set_mem_total(u64(r, "maxmem"));
      g->set_uptime_seconds(u64(r, "uptime"));
    } else if (type == "storage") {
      if (str(r, "status") != "available") continue;
      bool shared = r.value("shared", 0) == 1;
      // shared storages appear once per node: keep one
      if (shared && std::any_of(cache_.storages().begin(), cache_.storages().end(),
                                [&](const dash::PveStorage &s) { return s.name() == str(r, "storage"); }))
        continue;
      auto *s = cache_.add_storages();
      s->set_name(str(r, "storage"));
      s->set_node(shared ? "" : str(r, "node"));
      s->set_used(u64(r, "disk"));
      s->set_total(u64(r, "maxdisk"));
      s->set_shared(shared);
    }
  }
  std::sort(cache_.mutable_nodes()->begin(), cache_.mutable_nodes()->end(),
            [](const dash::PveNode &a, const dash::PveNode &b) { return a.name() < b.name(); });
  std::sort(cache_.mutable_guests()->begin(), cache_.mutable_guests()->end(),
            [](const dash::PveGuest &a, const dash::PveGuest &b) { return a.vmid() < b.vmid(); });
  return true;
}

void Proxmox::refresh_backup(std::vector<std::string> &) {
  auto res = http_.get(cfg_.pve_url + "/api2/json/cluster/tasks",
                       {"Authorization: PVEAPIToken=" + cfg_.pve_token});
  if (!res.ok()) return; // the resources call reports connection problems
  try {
    const json data = json::parse(res.body).at("data");
    const json *newest = nullptr;
    for (const auto &t : data) {
      if (str(t, "type") != "vzdump" || !t.contains("endtime")) continue; // still running
      if (!newest || u64(t, "starttime") > u64(*newest, "starttime")) newest = &t;
    }
    if (!newest) return;
    auto *b = cache_.mutable_last_backup();
    b->set_started_at(u64(*newest, "starttime") * 1000);
    b->set_ended_at(u64(*newest, "endtime") * 1000);
    b->set_status(str(*newest, "status"));
    b->set_ok(b->status() == "OK");
    b->set_node(str(*newest, "node"));
  } catch (const std::exception &e) {
    std::cerr << "[Proxmox] tasks: " << e.what() << "\n";
  }
}
