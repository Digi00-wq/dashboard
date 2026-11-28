// Proxmox VE reader for the homelab page: nodes, guests (VMs/containers), storages and the
// last vzdump backup, via the PVE REST API with a read-only API token (PVE_URL / PVE_TOKEN,
// role PVEAuditor). Used by the worker thread in main.cpp, result goes into Dashboard.homelab
// (shown only to users with the SERVER permission, see web.cpp filter()).
#pragma once

#include "config.h"
#include "dashboard.pb.h"
#include "http_client.h"

#include <chrono>
#include <string>
#include <vector>

class Proxmox {
public:
  explicit Proxmox(const Config &cfg);

  // Fills `out` from a cache that is refreshed at most every 30 s (cluster/resources is cheap,
  // backups every 5 min). Worker thread only.
  void fill(dashboard_backend::Homelab &out, std::vector<std::string> &errors);

private:
  bool refresh(std::vector<std::string> &errors);
  void refresh_backup(std::vector<std::string> &errors);

  const Config &cfg_;
  HttpClient http_;
  dashboard_backend::Homelab cache_;
  std::chrono::steady_clock::time_point next_{}, next_backup_{};
  std::string last_error_;
};
