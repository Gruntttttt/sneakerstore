"""Threshold state for a sequence of validated collector samples."""

import math


class InvalidTelemetrySample(ValueError):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


class Alerts:
    def __init__(self, thresholds, probes):
        self.thresholds = thresholds
        self.probes = probes
        self.previous = None
        self.cpu_since = None
        self.health_failures = 0

    def evaluate(self, sample, now, recovery=False):
        t = self.thresholds
        stamp = sample["timestamp"]
        host_cpu = sample["host_cpu_pct"]
        cpu_window = sample.get("host_cpu_window_seconds")
        if (type(cpu_window) not in (int, float)
                or not t["sample_interval_s"] <= cpu_window < t["max_sample_age_s"]):
            raise InvalidTelemetrySample("telemetry_cpu_window")
        cpu_psi = sample["cpu_psi"]["some"]
        memory_psi = sample["memory_psi"]["full"]
        available = sample["mem_available_mib"]
        slice_used = sample["slice"]["memory_pct"]
        disk = sample["disk_free_mib"]
        available_disk = min(disk["root"], disk["docker"])
        oom = sample["oom_kill"]
        if (any(type(n) not in (int, float) or not math.isfinite(n) or n < 0 for n in
                (stamp, host_cpu, cpu_psi, memory_psi, available, slice_used, disk["root"], disk["docker"], oom))
                or host_cpu > 100):
            raise ValueError("non-finite or invalid telemetry")
        if not -t["max_clock_lead_s"] <= now - stamp < t["max_sample_age_s"]:
            raise InvalidTelemetrySample("telemetry_clock_lead" if stamp > now else "telemetry_stale_sample")
        previous = self.previous
        gap = stamp - previous["timestamp"] if previous else 0
        if previous and (gap <= 0 or (gap >= t["max_sample_age_s"] and not recovery)):
            raise InvalidTelemetrySample("telemetry_nonmonotonic_sample" if gap <= 0 else "telemetry_sample_gap")

        warnings, stops = [], []
        if gap >= t["max_sample_age_s"]:
            # A fresh sample can restore the recovery baseline after a gap,
            # but cannot itself count towards consecutive healthy samples.
            warnings.append("telemetry_gap")
        if type(sample["guard_latched"]) is not bool:
            raise ValueError("invalid latch state")
        if sample["guard_latched"]:
            stops.append("guard_latched")
        if available < t["mem_available_abort_mib"]:
            stops.append("host_memory")
        elif available < t["mem_available_warn_mib"]:
            warnings.append("host_memory")
        if available < t["guard_pressure_mem_mib"] and memory_psi >= t["memory_psi_full_abort_pct"]:
            stops.append("memory_psi")
        if slice_used > t["slice_memory_abort_pct"]:
            stops.append("slice_memory")
        elif slice_used > t["slice_memory_warn_pct"]:
            warnings.append("slice_memory")
        if available_disk < t["disk_abort_mib"]:
            stops.append("disk_free")
        elif available_disk < t["disk_warn_mib"]:
            warnings.append("disk_free")

        cpu = max(host_cpu, cpu_psi)
        if cpu > t["host_cpu_warn_pct"]:
            warnings.append("cpu_saturation")
        if cpu > t["host_cpu_abort_pct"]:
            if self.cpu_since is None:
                self.cpu_since = stamp
            if stamp - self.cpu_since >= t["cpu_sustained_s"]:
                stops.append("cpu_saturation")
        else:
            self.cpu_since = None

        health = sample["health"]
        containers = sample["containers"]
        if any(type(health[probe]) is not bool for probe in self.probes):
            raise ValueError("invalid probe state")
        unhealthy = [name for name, item in containers.items() if item["health"] == "unhealthy"]
        unhealthy += [probe for probe in self.probes if not health[probe]]
        self.health_failures = self.health_failures + 1 if unhealthy else 0
        if unhealthy:
            warnings.append("health:" + ",".join(sorted(set(unhealthy))))
        if self.health_failures >= t["health_failure_samples"]:
            stops.append("health")
        if previous:
            if oom < previous["oom_kill"]:
                raise InvalidTelemetrySample("telemetry_oom_counter_reset")
            if oom > previous["oom_kill"]:
                stops.append("oom_kill")
            if containers.keys() != previous["containers"].keys():
                stops.append("container_set_changed")
            for name, item in containers.items():
                old = previous["containers"].get(name)
                if old and (item["id"] != old["id"] or
                            item["restart_count"] - old["restart_count"] >= t["restart_alert_delta"]):
                    stops.append("container_restart:" + name)

        self.previous = sample
        return warnings, stops
