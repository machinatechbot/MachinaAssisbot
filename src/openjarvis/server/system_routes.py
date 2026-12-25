"""Real hardware telemetry for the Machina dashboard (CPU/RAM/disks/GPU)."""

from __future__ import annotations

import logging

from fastapi import APIRouter

logger = logging.getLogger(__name__)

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
                    temp = pynvml.nvmlDeviceGetTemperature(h, pynvml.NVML_TEMPERATURE_GPU)
                except Exception:
                    temp = None
                out.append(
                    {
                        "name": pynvml.nvmlDeviceGetName(h),
                        "util_pct": util.gpu,
                        "mem_used_gb": round(mem.used / 1e9, 2),
                        "mem_total_gb": round(mem.total / 1e9, 2),
                        "temp_c": temp,
                    }
                )
            return out
        finally:
            pynvml.nvmlShutdown()
    except Exception as exc:  # noqa: BLE001
        logger.debug("system telemetry: pynvml unavailable: %s", exc)
        return []


@system_router.get("/telemetry")
async def get_system_telemetry():
    """RAM/CPU/disks/processes (psutil) + GPU (pynvml, if present).

    No DEMO fallback here: each field is either a real reading or absent,
    so the frontend can keep showing its DEMO chip when a field is missing.
    """
    import psutil

    vm = psutil.virtual_memory()
    disks = []
    for part in psutil.disk_partitions(all=False):
        try:
            u = psutil.disk_usage(part.mountpoint)
            disks.append(
                {
                    "mount": part.mountpoint,
                    "used_gb": round(u.used / 1e9, 2),
                    "total_gb": round(u.total / 1e9, 2),
                    "pct": u.percent,
                }
            )
        except OSError:
            continue

    procs = sorted(
        (
            {"pid": p.pid, "name": p.info["name"], "cpu_pct": p.info["cpu_percent"] or 0.0}
            for p in psutil.process_iter(["name", "cpu_percent"])
        ),
        key=lambda d: d["cpu_pct"],
        reverse=True,
    )[:10]

    return {
        "cpu_pct": psutil.cpu_percent(interval=0.1),
        "cpu_cores": psutil.cpu_count(logical=True),
        "ram_used_gb": round(vm.used / 1e9, 2),
        "ram_total_gb": round(vm.total / 1e9, 2),
        "ram_pct": vm.percent,
        "disks": disks,
        "top_processes": procs,
        "gpus": _gpu_stats(),
    }
