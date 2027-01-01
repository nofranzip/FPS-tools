//! Los ajustes, explicados en simple. Los valores vienen de WinUtil y Win11Debloat.
use crate::equipo::Equipo;
use crate::registro::{Dato, Raiz, Raiz::*};

#[derive(Clone, Copy)]
pub enum V {
    N(u32),
    T(&'static str),
    B(&'static [u8]),
    Nada, // el valor no existe
}

impl V {
    pub fn dato(self) -> Option<Dato> {
        match self {
            V::N(n) => Some(Dato::numero(n)),
            V::T(t) => Some(Dato::texto(t)),
            V::B(b) => Some(Dato::binario(b)),
            V::Nada => None,
        }
    }
}

pub struct Reg {
    pub raiz: Raiz,
    pub ruta: &'static str,
    pub nombre: &'static str,
    pub pone: V,
    /// Cómo viene Windows de fábrica. Solo se usa si no hay copia de lo que había.
    pub fabrica: V,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Extra {
    No,
    Energia,
    Hibernar,
    Nvidia(u32, u32), // ajuste del Panel de control y su valor
}

#[derive(Clone, Copy, PartialEq)]
pub enum Nivel {
    Recomendado,
    Opcional,
}

pub struct Ajuste {
    pub id: &'static str,
    pub grupo: &'static str,
    pub nombre: &'static str,
    pub nota: &'static str,
    /// Lo que se pierde, si se pierde algo.
    pub ojo: &'static str,
    pub nivel: Nivel,
    pub regs: &'static [Reg],
    /// Servicio y cómo viene de fábrica (2 automático, 3 manual). El ajuste lo desactiva.
    pub servicios: &'static [(&'static str, u32)],
    pub extra: Extra,
}

impl Ajuste {
    pub fn recomendado(&self, e: &Equipo) -> bool {
        self.nivel == Nivel::Recomendado && !(self.extra == Extra::Energia && e.portatil)
    }
}

const fn r(raiz: Raiz, ruta: &'static str, nombre: &'static str, pone: V, fabrica: V) -> Reg {
    Reg { raiz, ruta, nombre, pone, fabrica }
}

use Nivel::*;
use V::*;

const ENTREGA: &str = r"Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager";
const AVANZADO: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced";
const EDGE: &str = r"SOFTWARE\Policies\Microsoft\Edge";
const BRAVE: &str = r"SOFTWARE\Policies\BraveSoftware\Brave";
const SISTEMA: &str = r"SOFTWARE\Policies\Microsoft\Windows\System";

const JUEGOS: &str = "Juegos y velocidad";
const FONDO: &str = "Cosas que trabajan de fondo";
const PUBLI: &str = "Publicidad y espionaje de Windows";
const OTROS: &str = "Navegadores";
/// Estos salen en la página de la tarjeta de video, no con los demás.
pub const NVIDIA: &str = "Ajustes del panel de NVIDIA";

const BASE: Ajuste = Ajuste { id: "", grupo: "", nombre: "", nota: "", ojo: "", nivel: Opcional, regs: &[], servicios: &[], extra: Extra::No };

pub static AJUSTES: &[Ajuste] = &[
    Ajuste {
        id: "energia", grupo: JUEGOS, nivel: Recomendado, extra: Extra::Energia,
        nombre: "Procesador siempre a tope",
        nota: "Usa el plan de energía de alto rendimiento para que el procesador no se frene solo.",
        ojo: "Gasta más luz. En un notebook, la batería dura menos.",
        ..BASE
    },
    Ajuste {
        id: "modo_juego", grupo: JUEGOS, nivel: Recomendado,
        nombre: "Modo de juego de Windows",
        nota: "Al jugar, Windows le da prioridad al juego y posterga sus actualizaciones.",
        regs: &[
            r(Usuario, r"Software\Microsoft\GameBar", "AllowAutoGameMode", N(1), Nada),
            r(Usuario, r"Software\Microsoft\GameBar", "AutoGameModeEnabled", N(1), Nada),
        ],
        ..BASE
    },
    Ajuste {
        id: "grabacion", grupo: JUEGOS, nivel: Recomendado,
        nombre: "Apagar la grabación de Xbox",
        nota: "Evita que Windows grabe tus partidas de fondo. Los juegos de Xbox siguen funcionando.",
        ojo: "Win + G ya no graba. OBS y los demás programas graban igual.",
        regs: &[
            r(Usuario, r"System\GameConfigStore", "GameDVR_Enabled", N(0), N(1)),
            r(Usuario, r"SOFTWARE\Microsoft\Windows\CurrentVersion\GameDVR", "AppCaptureEnabled", N(0), Nada),
            r(Pc, r"SOFTWARE\Policies\Microsoft\Windows\GameDVR", "AllowGameDVR", N(0), Nada),
        ],
        ..BASE
    },
    Ajuste {
        id: "raton", grupo: JUEGOS,
        nombre: "Quitar la aceleración del mouse",
        nota: "El puntero avanza siempre lo mismo que tu mano. Ayuda a apuntar en juegos de disparos.",
        ojo: "Los primeros días se siente distinto.",
        regs: &[
            r(Usuario, r"Control Panel\Mouse", "MouseSpeed", T("0"), T("1")),
            r(Usuario, r"Control Panel\Mouse", "MouseThreshold1", T("0"), T("6")),
            r(Usuario, r"Control Panel\Mouse", "MouseThreshold2", T("0"), T("10")),
        ],
        ..BASE
    },
    Ajuste {
        id: "teclas", grupo: JUEGOS,
        nombre: "Que apretar Shift 5 veces no interrumpa",
        nota: "Quita el aviso de teclas especiales que te saca del juego.",
        regs: &[r(Usuario, r"Control Panel\Accessibility\StickyKeys", "Flags", T("506"), T("510"))],
        ..BASE
    },
    Ajuste {
        id: "transparencia", grupo: JUEGOS, nivel: Recomendado,
        nombre: "Quitar las transparencias",
        nota: "El menú y la barra de tareas se ven lisos y la tarjeta de video trabaja menos.",
        regs: &[r(Usuario, r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "EnableTransparency", N(0), N(1))],
        ..BASE
    },
    Ajuste {
        id: "efectos", grupo: JUEGOS,
        nombre: "Quitar las animaciones",
        nota: "Las ventanas se abren y cierran al instante. Se nota más en un PC lento.",
        ojo: "Windows se ve más seco. Se nota al reiniciar.",
        regs: &[
            r(Usuario, r"Control Panel\Desktop", "MenuShowDelay", T("200"), T("400")),
            r(Usuario, r"Control Panel\Desktop", "UserPreferencesMask", B(&[144, 18, 3, 128, 16, 0, 0, 0]), B(&[158, 30, 7, 128, 18, 0, 0, 0])),
            r(Usuario, r"Control Panel\Desktop\WindowMetrics", "MinAnimate", T("0"), T("1")),
            r(Usuario, AVANZADO, "ListviewShadow", N(0), N(1)),
            r(Usuario, AVANZADO, "TaskbarAnimations", N(0), N(1)),
            r(Usuario, r"Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects", "VisualFXSetting", N(3), N(0)),
            r(Usuario, r"Software\Microsoft\Windows\DWM", "EnableAeroPeek", N(0), N(1)),
        ],
        ..BASE
    },
    Ajuste {
        id: "servicios", grupo: FONDO, nivel: Recomendado,
        nombre: "Apagar servicios que casi nadie usa",
        nota: "Mapas sin conexión, fax, archivos de red sin conexión y el modo de tienda.",
        ojo: "Solo los necesitas si usas un fax o carpetas de red de una empresa.",
        servicios: &[("MapsBroker", 2), ("Fax", 3), ("CscService", 3), ("RetailDemo", 3)],
        ..BASE
    },
    Ajuste {
        id: "compartir", grupo: FONDO, nivel: Recomendado,
        nombre: "No regalar tu internet",
        nota: "Windows deja de subir actualizaciones a otros PC con tu conexión. Las tuyas llegan igual.",
        regs: &[r(Pc, r"SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization", "DODownloadMode", N(0), Nada)],
        ..BASE
    },
    Ajuste {
        id: "edge_fondo", grupo: FONDO, nivel: Recomendado,
        nombre: "Que Edge no quede abierto de fondo",
        nota: "Edge deja de cargarse al prender el PC y se cierra de verdad.",
        regs: &[
            r(Pc, EDGE, "StartupBoostEnabled", N(0), Nada),
            r(Pc, EDGE, "BackgroundModeEnabled", N(0), Nada),
        ],
        ..BASE
    },
    Ajuste {
        id: "buscador", grupo: FONDO,
        nombre: "Apagar el indexado de archivos",
        nota: "Windows deja de revisar todo el disco de fondo. Alivia mucho a los discos mecánicos.",
        ojo: "Buscar archivos en el menú Inicio será más lento.",
        servicios: &[("WSearch", 2)],
        ..BASE
    },
    Ajuste {
        id: "segundo_plano", grupo: FONDO,
        nombre: "Apps de la tienda quietas",
        nota: "Las apps de Microsoft Store no trabajan mientras están cerradas.",
        ojo: "Pueden dejar de llegarte avisos de esas apps, como los de WhatsApp.",
        regs: &[r(Usuario, r"Software\Microsoft\Windows\CurrentVersion\BackgroundAccessApplications", "GlobalUserDisabled", N(1), Nada)],
        ..BASE
    },
    Ajuste {
        id: "hibernar", grupo: FONDO, extra: Extra::Hibernar,
        nombre: "Quitar la hibernación",
        nota: "Libera varios GB del disco principal: Windows guarda ahí una copia de la RAM.",
        ojo: "También quita el inicio rápido, así que con disco mecánico el PC tarda más en prender.",
        ..BASE
    },
    Ajuste {
        id: "telemetria", grupo: PUBLI, nivel: Recomendado,
        nombre: "No enviar datos de uso a Microsoft",
        nota: "Apaga el servicio que junta y envía cómo usas el PC, lo que escribes y lo que dictas.",
        regs: &[
            r(Pc, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\DataCollection", "AllowTelemetry", N(0), Nada),
            r(Usuario, r"Software\Microsoft\Windows\CurrentVersion\AdvertisingInfo", "Enabled", N(0), Nada),
            r(Usuario, r"Software\Microsoft\Windows\CurrentVersion\Privacy", "TailoredExperiencesWithDiagnosticDataEnabled", N(0), Nada),
            r(Usuario, r"Software\Microsoft\Speech_OneCore\Settings\OnlineSpeechPrivacy", "HasAccepted", N(0), Nada),
            r(Usuario, r"Software\Microsoft\Input\TIPC", "Enabled", N(0), Nada),
            r(Usuario, r"Software\Microsoft\InputPersonalization", "RestrictImplicitInkCollection", N(1), Nada),
            r(Usuario, r"Software\Microsoft\InputPersonalization", "RestrictImplicitTextCollection", N(1), Nada),
            r(Usuario, r"Software\Microsoft\InputPersonalization\TrainedDataStore", "HarvestContacts", N(0), Nada),
            r(Usuario, r"Software\Microsoft\Siuf\Rules", "NumberOfSIUFInPeriod", N(0), Nada),
        ],
        servicios: &[("DiagTrack", 2)],
        ..BASE
    },
    Ajuste {
        id: "actividad", grupo: PUBLI, nivel: Recomendado,
        nombre: "No guardar tu historial de actividad",
        nota: "Windows deja de registrar y subir qué programas y archivos abriste.",
        regs: &[
            r(Pc, SISTEMA, "PublishUserActivities", N(0), Nada),
            r(Pc, SISTEMA, "UploadUserActivities", N(0), Nada),
        ],
        ..BASE
    },
    Ajuste {
        id: "publicidad", grupo: PUBLI, nivel: Recomendado,
        nombre: "Sin anuncios ni apps que se instalan solas",
        nota: "Quita las sugerencias del menú Inicio y evita que Windows instale juegos o apps sin permiso.",
        regs: &[
            r(Pc, r"SOFTWARE\Policies\Microsoft\Windows\CloudContent", "DisableWindowsConsumerFeatures", N(1), Nada),
            r(Usuario, ENTREGA, "SilentInstalledAppsEnabled", N(0), N(1)),
            r(Usuario, ENTREGA, "PreInstalledAppsEnabled", N(0), N(1)),
            r(Usuario, ENTREGA, "OemPreInstalledAppsEnabled", N(0), N(1)),
            r(Usuario, ENTREGA, "SystemPaneSuggestionsEnabled", N(0), N(1)),
            r(Usuario, ENTREGA, "SoftLandingEnabled", N(0), N(1)),
            r(Usuario, ENTREGA, "SubscribedContent-310093Enabled", N(0), N(1)),
            r(Usuario, ENTREGA, "SubscribedContent-338388Enabled", N(0), N(1)),
            r(Usuario, ENTREGA, "SubscribedContent-338389Enabled", N(0), N(1)),
            r(Usuario, ENTREGA, "SubscribedContent-338393Enabled", N(0), N(1)),
            r(Usuario, ENTREGA, "SubscribedContent-353694Enabled", N(0), N(1)),
            r(Usuario, ENTREGA, "SubscribedContent-353696Enabled", N(0), N(1)),
            r(Usuario, AVANZADO, "ShowSyncProviderNotifications", N(0), N(1)),
            r(Usuario, AVANZADO, "Start_IrisRecommendations", N(0), Nada),
            r(Usuario, r"SOFTWARE\Microsoft\Windows\CurrentVersion\UserProfileEngagement", "ScoobeSystemSettingEnabled", N(0), Nada),
        ],
        ..BASE
    },
    Ajuste {
        id: "bing", grupo: PUBLI, nivel: Recomendado,
        nombre: "Menú Inicio sin resultados de Bing",
        nota: "Al buscar en Inicio solo salen tus archivos y programas, y responde más rápido.",
        regs: &[
            r(Usuario, r"Software\Microsoft\Windows\CurrentVersion\Search", "BingSearchEnabled", N(0), Nada),
            r(Usuario, r"Software\Policies\Microsoft\Windows\Explorer", "DisableSearchBoxSuggestions", N(1), Nada),
        ],
        ..BASE
    },
    Ajuste {
        id: "noticias", grupo: PUBLI, nivel: Recomendado,
        nombre: "Quitar el clima y las noticias de la barra",
        nota: "El panel de noticias abre un navegador escondido que gasta RAM todo el tiempo.",
        regs: &[
            r(Pc, r"SOFTWARE\Policies\Microsoft\Dsh", "AllowNewsAndInterests", N(0), Nada),
            r(Pc, r"SOFTWARE\Policies\Microsoft\Windows\Windows Feeds", "EnableFeeds", N(0), Nada),
        ],
        ..BASE
    },
    Ajuste {
        id: "ia", grupo: PUBLI, nivel: Recomendado,
        nombre: "Apagar Copilot y Recall",
        nota: "Sin el asistente de Windows ni las capturas automáticas de tu pantalla.",
        regs: &[
            r(Usuario, r"Software\Policies\Microsoft\Windows\WindowsCopilot", "TurnOffWindowsCopilot", N(1), Nada),
            r(Pc, r"SOFTWARE\Policies\Microsoft\Windows\WindowsCopilot", "TurnOffWindowsCopilot", N(1), Nada),
            r(Usuario, AVANZADO, "ShowCopilotButton", N(0), Nada),
            r(Pc, r"SOFTWARE\Policies\Microsoft\Windows\WindowsAI", "DisableAIDataAnalysis", N(1), Nada),
        ],
        ..BASE
    },
    Ajuste {
        id: "ubicacion", grupo: PUBLI,
        nombre: "Apagar la ubicación",
        nota: "Ninguna app puede saber dónde está tu PC.",
        ojo: "El clima y los mapas no sabrán tu ciudad.",
        regs: &[r(Pc, r"SOFTWARE\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\location", "Value", T("Deny"), T("Allow"))],
        ..BASE
    },
    Ajuste {
        id: "edge_limpio", grupo: OTROS,
        nombre: "Edge sin compras, premios ni avisos",
        nota: "Para quien lo usa: quita Rewards, las ofertas y las recomendaciones.",
        ojo: "Edge dirá que lo administra una organización. Es por este ajuste.",
        regs: &[
            r(Pc, EDGE, "PersonalizationReportingEnabled", N(0), Nada),
            r(Pc, EDGE, "ShowRecommendationsEnabled", N(0), Nada),
            r(Pc, EDGE, "HideFirstRunExperience", N(1), Nada),
            r(Pc, EDGE, "UserFeedbackAllowed", N(0), Nada),
            r(Pc, EDGE, "EdgeShoppingAssistantEnabled", N(0), Nada),
            r(Pc, EDGE, "ShowMicrosoftRewards", N(0), Nada),
            r(Pc, EDGE, "DiagnosticData", N(0), Nada),
            r(Pc, EDGE, "DefaultBrowserSettingsCampaignEnabled", N(0), Nada),
        ],
        ..BASE
    },
    Ajuste {
        id: "brave_limpio", grupo: OTROS,
        nombre: "Brave sin billetera, premios, VPN ni IA",
        nota: "Deja solo el navegador y su bloqueador de anuncios.",
        ojo: "No lo actives si usas Brave Rewards o la billetera. Brave dirá que lo administra una organización.",
        regs: &[
            r(Pc, BRAVE, "BraveRewardsDisabled", N(1), Nada),
            r(Pc, BRAVE, "BraveWalletDisabled", N(1), Nada),
            r(Pc, BRAVE, "BraveVPNDisabled", N(1), Nada),
            r(Pc, BRAVE, "BraveAIChatEnabled", N(0), Nada),
            r(Pc, BRAVE, "BraveNewsDisabled", N(1), Nada),
            r(Pc, BRAVE, "BraveTalkDisabled", N(1), Nada),
            r(Pc, BRAVE, "BraveP3AEnabled", N(0), Nada),
            r(Pc, BRAVE, "BraveStatsPingEnabled", N(0), Nada),
        ],
        ..BASE
    },
    Ajuste {
        id: "nv_energia", grupo: NVIDIA, extra: Extra::Nvidia(0x1057EB71, 1),
        nombre: "Máximo rendimiento al jugar",
        nota: "La tarjeta no baja su velocidad mientras hay un juego abierto. Evita tirones.",
        ojo: "Gasta más luz y calienta un poco más.",
        ..BASE
    },
    Ajuste {
        id: "nv_texturas", grupo: NVIDIA, extra: Extra::Nvidia(0x00CE2691, 10),
        nombre: "Texturas más livianas",
        nota: "El driver filtra las texturas más rápido en todos los juegos, sin modificar ninguno.",
        ojo: "De lejos se ven un poco menos nítidas.",
        ..BASE
    },
    Ajuste {
        id: "nv_sombreadores", grupo: NVIDIA, extra: Extra::Nvidia(0x00AC8497, 10240),
        nombre: "Más espacio para sombreadores",
        nota: "Guarda hasta 10 GB de efectos ya preparados, para que los juegos no los rehagan y den menos tirones.",
        ojo: "Puede ocupar hasta 10 GB del disco.",
        ..BASE
    },
    Ajuste {
        id: "nv_respuesta", grupo: NVIDIA, extra: Extra::Nvidia(0x007BA09E, 1),
        nombre: "Responder más rápido al mouse y teclado",
        nota: "El juego prepara menos imágenes por adelantado, así tus movimientos se ven antes.",
        ojo: "Con un procesador justo puedes perder algunos FPS.",
        ..BASE
    },
];

#[test]
fn sin_repetidos() {
    let mut v = std::collections::HashSet::new();
    for a in AJUSTES {
        assert!(v.insert(a.id.to_string()), "id repetido {}", a.id);
        assert!(!a.regs.is_empty() || !a.servicios.is_empty() || a.extra != Extra::No);
        // dos ajustes con el mismo valor se pisarían al deshacer
        for g in a.regs {
            assert!(v.insert(format!("{:?}{}|{}", g.raiz, g.ruta, g.nombre).to_lowercase()), "valor repetido {}", g.nombre);
        }
        for s in a.servicios {
            assert!(v.insert(s.0.to_lowercase()), "servicio repetido {}", s.0);
        }
    }
}
