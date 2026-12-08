from django.apps import AppConfig
from django.utils.module_loading import autodiscover_modules


class VeneerConfig(AppConfig):
    name = "veneer_django"

    def ready(self) -> None:
        # Each `<app>/functions.py` declares server functions, as `admin.py` does for the admin.
        autodiscover_modules("functions")
        from .conf import veneer_settings
        from .functions import registry

        manifest = veneer_settings()["JS_FUNCTIONS_MANIFEST"]
        if manifest is not None:
            # A bad file or a name in both manifests stops the app here, not on a call.
            registry.load_js_manifest(manifest)
