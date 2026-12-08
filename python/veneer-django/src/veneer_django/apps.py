from django.apps import AppConfig
from django.utils.module_loading import autodiscover_modules


class VeneerConfig(AppConfig):
    name = "veneer_django"

    def ready(self) -> None:
        # Each `<app>/functions.py` declares server functions, as `admin.py` does for the admin.
        autodiscover_modules("functions")
