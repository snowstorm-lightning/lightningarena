"""LightningArena public package and command-line entry point."""

from importlib.metadata import version

__version__ = version("lightningarena")


def __getattr__(name):
    # Keep version discovery and OJ imports independent of the episode runtime.
    from importlib import import_module

    modules = {
        "run": "sdk",
        "run_async": "sdk",
        "Session": "session",
        "run_batch": "session",
        "Request": "model_clients",
        "Response": "model_clients",
        "RawCodeAgent": "agents",
        "load_task": "tasks",
        "Action": "core",
        "Budget": "core",
        "Environment": "environments",
        "Evaluator": "evaluation.independent",
        "Experiment": "experiments",
        "CodingAgent": "agents",
        "ScriptedAgent": "agents",
        "SingleShotAgent": "agents",
        "MockModelClient": "model_clients",
        "OpenAICompatibleClient": "model_clients",
        "example_agent": "examples",
        "replay": "trajectories",
        "reevaluate": "trajectories",
        "reexecute": "trajectories",
    }
    if name not in modules:
        raise AttributeError(name)
    value = getattr(import_module(f".{modules[name]}", __name__), name)
    globals()[name] = value
    return value
