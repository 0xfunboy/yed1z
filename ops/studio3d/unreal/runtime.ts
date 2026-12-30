import {modeHeader,modeSource} from './runtime-mode.ts';
import {keeperHeader,keeperSource} from './runtime-keeper.ts';
import {rulesHeader,nativeTests} from './runtime-rules.ts';
import {dockHeader,dockSource,paint} from './runtime-world.ts';

const descriptor={
    FileVersion:3, EngineAssociation:'5.8',Category:'Games',Description:'Lantern Quay. A local third-person harbor delivery.',
    Modules:[{Name:'Yed1zHarbor',Type:'Runtime',LoadingPhase:'Default'}],
    Plugins:['Yed1zStudio','Interchange','InterchangeAssets','MovieRenderPipeline','GameplayAbilities','Niagara',
        'ProceduralMeshComponent'].map(Name=>({Name,Enabled:true})),
    TargetPlatforms:['Windows','Linux']
};
const target=(editor:boolean)=>`using UnrealBuildTool;

public class Yed1zHarbor${editor?'Editor':''}Target : TargetRules
{
    public Yed1zHarbor${editor?'Editor':''}Target(TargetInfo Target) : base(Target)
    {
        Type = TargetType.${editor?'Editor':'Game'};
        DefaultBuildSettings = BuildSettingsVersion.Latest;
        IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_8;
        ExtraModuleNames.Add("Yed1zHarbor");
    }
}
`;
const build=`using UnrealBuildTool;

public class Yed1zHarbor : ModuleRules
{
    public Yed1zHarbor(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new[] {
            "Core", "CoreUObject", "Engine", "AIModule", "GameplayAbilities", "GameplayTags", "GameplayTasks"
        });
        PrivateDependencyModuleNames.AddRange(new[] {
            "InputCore", "AssetRegistry", "ProceduralMeshComponent", "Niagara", "PhysicsCore"
        });
    }
}
`;
const engine=`[/Script/EngineSettings.GameMapsSettings]
GameDefaultMap=/Game/Yed1z/Maps/Harbor
EditorStartupMap=/Game/Yed1z/Maps/Harbor
GlobalDefaultGameMode=/Script/Yed1zHarbor.Yed1zHarborMode

[/Script/Engine.RendererSettings]
r.DefaultFeature.MotionBlur=False
r.DefaultFeature.AutoExposure=False
r.DefaultFeature.Bloom=True
r.DynamicGlobalIlluminationMethod=0
r.ReflectionMethod=0
r.Shadow.Virtual.Enable=0

[/Script/Engine.EndUserSettings]
bSendAnonymousUsageDataToEpic=False

[/Script/UnrealEd.AnalyticsPrivacySettings]
bSendUsageData=False
`;
const game=`[/Script/EngineSettings.GeneralProjectSettings]
ProjectID=440EAC441E5D44698CEA19B85C8E2732
ProjectName=Lantern Quay
ProjectVersion=1.0.0
Description=Carry the keeper's signal pack to the harbor gauge.

[/Script/UnrealEd.ProjectPackagingSettings]
+MapsToCook=(FilePath="/Game/Yed1z/Maps/Harbor")
+DirectoriesToAlwaysCook=(Path="/Game/Yed1z")
bUsePakFile=True
bGenerateChunks=False
`;

export function runtimeFiles():Record<string,string>{
    const folder='Source/Yed1zHarbor/';
    return {
        'Yed1zHarbor.uproject':JSON.stringify(descriptor,null,2)+'\n',
        'Source/Yed1zHarbor.Target.cs':target(false),
        'Source/Yed1zHarborEditor.Target.cs':target(true),
        'Config/DefaultEngine.ini':engine,
        'Config/DefaultGame.ini':game,
        [folder+'Yed1zHarbor.Build.cs']:build,
        [folder+'Private/Yed1zHarbor.cpp']:'#include "Modules/ModuleManager.h"\nIMPLEMENT_PRIMARY_GAME_MODULE(FDefaultGameModuleImpl, Yed1zHarbor, "Yed1zHarbor");\n',
        [folder+'Public/Yed1zHarborMode.h']:modeHeader,
        [folder+'Private/Yed1zHarborMode.cpp']:modeSource,
        [folder+'Public/HarborKeeper.h']:keeperHeader,
        [folder+'Private/HarborKeeper.cpp']:keeperSource,
        [folder+'Public/HarborRules.h']:rulesHeader,
        [folder+'Public/HarborDock.h']:dockHeader,
        [folder+'Private/HarborDock.cpp']:dockSource,
        [folder+'Private/HarborPaint.h']:paint,
        [folder+'Private/Tests/HarborRuntimeTests.cpp']:nativeTests
    };
}
