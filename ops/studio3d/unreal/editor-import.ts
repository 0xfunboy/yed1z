import {glbSource} from './editor-glb.ts';

const common=String.raw`#include "Yed1zImportCommandlet.h"
#include "AssetRegistry/AssetRegistryModule.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "FileHelpers.h"
#include "HAL/FileManager.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/EngineVersion.h"
#include "Misc/FileHelper.h"
#include "Misc/PackageName.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"
#include "UObject/Package.h"

DEFINE_LOG_CATEGORY_STATIC(LogYed1zImport, Log, All);
`;

const dispatch=String.raw`
namespace Yed1zEditor
{
static bool Stop(const TCHAR* Reason)
{
    UE_LOG(LogYed1zImport, Error, TEXT("%s"), Reason);
    return false;
}

static bool CleanDestination(const FString& Receipt)
{
    IFileManager& Files = IFileManager::Get();
    const FString Root = FPaths::Combine(FPaths::ProjectContentDir(), TEXT("Yed1z"));
    const FString Temporary = Receipt + TEXT(".partial");
    if (Files.IsSymlink(*FPaths::ProjectContentDir()) || Files.IsSymlink(*FPaths::ProjectSavedDir()) ||
        Files.IsSymlink(*Root) || Files.IsSymlink(*FPaths::GetPath(Receipt)) ||
        Files.IsSymlink(*Receipt) || Files.IsSymlink(*Temporary) ||
        Files.FileExists(*Receipt) || Files.FileExists(*Temporary)) return false;
    TArray<FString> Existing;
    if (Files.DirectoryExists(*Root))
    {
        Files.FindFiles(Existing, *FPaths::Combine(Root, TEXT("*")), true, true);
        if (!Existing.IsEmpty()) return false;
    }
    for (const TCHAR* Path : { MapPath, SequencePath, BlueprintPath, PresetPath, TEXT("/Game/Yed1z/Generated/M_Harbor") })
    {
        if (FindPackage(nullptr, Path) || FPackageName::DoesPackageExist(Path)) return false;
    }
    return true;
}

static bool SaveEvidence(const FString& Receipt, const FSourceArt& Prop, const FSourceArt& Actor,
    const FInspection& Evidence)
{
    const auto Result = MakeShared<FJsonObject>();
    Result->SetNumberField(TEXT("version"), 1);
    Result->SetBoolField(TEXT("success"), true);
    Result->SetStringField(TEXT("engine"), FEngineVersion::Current().ToString());
    Result->SetStringField(TEXT("map"), MapPath);
    Result->SetStringField(TEXT("sequence"), SequencePath);
    Result->SetStringField(TEXT("moviePreset"), PresetPath);
    Result->SetStringField(TEXT("blueprint"), BlueprintPath);
    Result->SetStringField(TEXT("assetSha1"), Prop.Fingerprint);
    Result->SetStringField(TEXT("characterSha1"), Actor.Fingerprint);
    Result->SetNumberField(TEXT("staticMeshes"), Evidence.StaticMeshes);
    Result->SetNumberField(TEXT("skeletalMeshes"), Evidence.SkeletalMeshes);
    Result->SetNumberField(TEXT("bones"), Evidence.Bones);
    Result->SetNumberField(TEXT("materials"), Evidence.Materials);
    Result->SetNumberField(TEXT("textures"), Evidence.Textures);
    Result->SetNumberField(TEXT("cameraCuts"), 1);
    Result->SetNumberField(TEXT("fps"), FrameRate);
    Result->SetNumberField(TEXT("frames"), Frames);
    TArray<TSharedPtr<FJsonValue>> Clips;
    for (const FString& Name : Evidence.Animations) Clips.Add(MakeShared<FJsonValueString>(Name));
    Result->SetArrayField(TEXT("animations"), Clips);
    const auto Capabilities = MakeShared<FJsonObject>();
    for (const TCHAR* Name : { TEXT("Interchange"), TEXT("InterchangeAssets"), TEXT("MovieRenderPipeline"),
        TEXT("IKRig"), TEXT("ControlRig"), TEXT("USDImporter") })
    {
        const auto Plugin = IPluginManager::Get().FindPlugin(Name);
        Capabilities->SetBoolField(Name, Plugin.IsValid() && Plugin->IsEnabled());
    }
    Result->SetObjectField(TEXT("enabledPlugins"), Capabilities);
    TArray<TSharedPtr<FJsonValue>> Packages;
    for (const UPackage* Package : Evidence.Packages)
    {
        if (!Package || !Package->GetName().StartsWith(TEXT("/Game/Yed1z/"))) return false;
        const FString Name = Package->GetName();
        const FString Path = FPackageName::LongPackageNameToFilename(Name, FPackageName::GetAssetPackageExtension());
        if (IFileManager::Get().FileSize(*Path) <= 64) return false;
        Packages.Add(MakeShared<FJsonValueString>(Name));
    }
    Result->SetArrayField(TEXT("packages"), Packages);
    const FString File = FPackageName::LongPackageNameToFilename(MapPath, FPackageName::GetMapPackageExtension());
    if (IFileManager::Get().FileSize(*File) <= 64) return false;

    FString Text;
    const auto Writer = TJsonWriterFactory<>::Create(&Text);
    if (!FJsonSerializer::Serialize(Result, Writer)) return false;
    const FString Temporary = Receipt + TEXT(".partial");
    IFileManager& Files = IFileManager::Get();
    return Files.MakeDirectory(*FPaths::GetPath(Receipt), true) &&
        FFileHelper::SaveStringToFile(Text, *Temporary, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM,
            &Files, FILEWRITE_NoReplaceExisting) &&
        Files.Move(*Receipt, *Temporary, false, false, false, true);
}
}

UYed1zImportCommandlet::UYed1zImportCommandlet()
{
    IsClient = false;
    IsServer = false;
    IsEditor = true;
    LogToConsole = true;
    ShowErrorCount = true;
}

bool UYed1zImportCommandlet::ImportProject()
{
    using namespace Yed1zEditor;
    if (!IsInGameThread() || UInterchangeManager::IsImporting())
        return Stop(TEXT("Wait for the current import to finish."));
    const FString Receipt = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("Yed1z"), TEXT("Import.json"));
    if (!CleanDestination(Receipt)) return Stop(TEXT("Choose a fresh Studio project. Existing content is preserved."));
    FSourceArt Prop, Actor;
    if (!InspectSource(false, Prop) || !InspectSource(true, Actor) || Prop.Bytes + Actor.Bytes > 8 * 1024 * 1024)
        return Stop(TEXT("Expected the two bounded, self-contained Studio GLB sources."));
    UWorld* World = UEditorLoadingAndSavingUtils::NewBlankMap(!IsRunningCommandlet());
    if (!World) return Stop(TEXT("Level creation cancelled or unavailable."));
    FInspection Evidence;
    if (!ImportArt(Prop, false, Evidence)) return Stop(TEXT("Prop import, baking or material validation failed."));
    if (!ImportArt(Actor, true, Evidence)) return Stop(TEXT("Keeper skeleton, materials or animation validation failed."));
    if (!CreateReview(World, Evidence.Packages)) return Stop(TEXT("Blueprint, level, camera or render preset creation failed."));
    if (!UEditorLoadingAndSavingUtils::SavePackages(Evidence.Packages, false))
        return Stop(TEXT("Could not save all generated content packages."));

    FSourceArt CurrentProp, CurrentActor;
    if (!InspectSource(false, CurrentProp) || !InspectSource(true, CurrentActor) ||
        CurrentProp.Fingerprint != Prop.Fingerprint || CurrentActor.Fingerprint != Actor.Fingerprint)
        return Stop(TEXT("Source art changed during import."));
    if (!SaveEvidence(Receipt, Prop, Actor, Evidence)) return Stop(TEXT("Package verification or receipt write failed."));
    UE_LOG(LogYed1zImport, Display, TEXT("Harbor import complete. Review materials and motion before release."));
    return true;
}

int32 UYed1zImportCommandlet::Main(const FString&)
{
    // Fixed inputs and destinations. No custom command line parameters are evaluated.
    return ImportProject() ? 0 : 1;
}
`;

export function importSource(material:string,sequence:string){
    return [common,material,glbSource,sequence,dispatch].join('\n');
}
