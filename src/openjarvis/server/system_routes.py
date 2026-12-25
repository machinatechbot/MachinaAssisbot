"""Real hardware telemetry for the Machina dashboard (CPU/RAM/disks/GPU)."""

from __future__ import annotations

import logging

import psutil
from fastapi import APIRouter

logger = logging.getLogger(__name__)

_GB = 1024**3  # como o Windows mostra
_procs: dict[int, psutil.Process] = {}  # cpu_percent mede entre duas leituras

system_router = APIRouter(prefix="/v1/system", tags=["system"])


def _gpu_stats() -> list[dict]:
    """Best-effort per-GPU stats via pynvml. Empty list if unavailable."""
    try:
        import warnings

        with warnings.catch_warnings():
            warnings.filterwarnings("ignore", category=FutureWarning)
            import pynvml  # type: ignore

        pynvml.nvmlInit()
        try:
            out = []
            for i in range(pynvml.nvmlDeviceGetCount()):
                h = pynvml.nvmlDeviceGetHandleByIndex(i)
                mem = pynvml.nvmlDeviceGetMemoryInfo(h)
                util = pynvml.nvmlDeviceGetUtilizationRates(h)
                try:
                    temp = pynvml.nvmlDeviceGetTemperature(
                        h, pynvml.NVML_TEMPERATURE_GPU
                    )
                except Exception:
                    temp = None
                out.append(
                    {
                        "name": pynvml.nvmlDeviceGetName(h),
                        "util_pct": util.gpu,
                        "mem_used_gb": round(mem.used / _GB, 2),
                        "mem_total_gb": round(mem.total / _GB, 2),
                        "temp_c": temp,
                    }
                )
            return out
        finally:
            pynvml.nvmlShutdown()
    except Exception as exc:  # noqa: BLE001
        logger.debug("system telemetry: pynvml unavailable: %s", exc)
        return []


def _cpu_temp() -> float | None:
    """Temperatura da CPU; o Windows não a expõe, então lá é sempre ``None``."""
    try:
        sensors = psutil.sensors_temperatures()
    except (AttributeError, OSError):
        return None
    for key in ("coretemp", "k10temp", "cpu_thermal"):
        if sensors.get(key):
            return max(s.current for s in sensors[key])
    return None


def _top_processes() -> tuple[list[dict], int]:
    """Processos abertos, do maior uso de CPU (0-100%) ao menor, e as threads."""
    cores = psutil.cpu_count() or 1
    alive = {p.pid: _procs.get(p.pid, p) for p in psutil.process_iter()}
    _procs.clear()
    _procs.update(alive)
    out, threads = [], 0
    for pid, proc in alive.items():
        if pid == 0:  # "System Idle Process": é a CPU parada, não uso
            continue
        try:
            with proc.oneshot():
                threads += proc.num_threads()
                pct = proc.cpu_percent() / cores
                name = proc.name() or f"PID {pid}"
                out.append({"pid": pid, "name": name, "cpu_pct": round(pct, 1)})
        except psutil.Error:
            continue
    out.sort(key=lambda d: d["cpu_pct"], reverse=True)
    return out, threads


@system_router.get("/telemetry")
def get_system_telemetry():
    """Leituras reais do PC (psutil) e da GPU (pynvml); o que falta vem ausente."""
    vm = psutil.virtual_memory()
    disks = []
    for part in psutil.disk_partitions(all=False):
        try:
            u = psutil.disk_usage(part.mountpoint)
        except OSError:
            continue
        disks.append(
            {
                "mount": part.mountpoint,
                "used_gb": round(u.used / _GB, 2),
                "total_gb": round(u.total / _GB, 2),
                "pct": u.percent,
            }
        )
    processes, threads = _top_processes()
    return {
        "cpu_pct": psutil.cpu_percent(interval=0.1),
        "cpu_cores": psutil.cpu_count(logical=True),
        "cpu_temp_c": _cpu_temp(),
        "ram_used_gb": round(vm.used / _GB, 2),
        "ram_total_gb": round(vm.total / _GB, 2),
        "ram_pct": vm.percent,
        "threads": threads,
        "disks": disks,
        "top_processes": processes,
        "gpus": _gpu_stats(),
    }
