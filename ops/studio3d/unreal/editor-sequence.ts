// Standalone native project content. UE ticks remain integral at exactly thirty frames per second.
export const sequenceSource=String.raw`
#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Channels/MovieSceneChannelProxy.h"
#include "Channels/MovieSceneDoubleChannel.h"
#include "Engine/Blueprint.h"
#include "Engine/BlueprintGeneratedClass.h"
#include "Engine/World.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/PlayerStart.h"
#include "GameFramework/WorldSettings.h"
#include "Kismet2/KismetEditorUtilities.h"
#include "LevelSequence.h"
#include "MoviePipelineDeferredPasses.h"
#include "MoviePipelineImageSequenceOutput.h"
#include "MoviePipelineOutputSetting.h"
#include "MoviePipelinePrimaryConfig.h"
#include "MovieScene.h"
#include "MovieSceneObjectBindingID.h"
#include "Sections/MovieScene3DTransformSection.h"
#include "Sections/MovieSceneCameraCutSection.h"
#include "Tracks/MovieScene3DTransformTrack.h"
#include "Tracks/MovieSceneCameraCutTrack.h"

namespace Yed1zEditor
{
constexpr int32 FrameRate = 30;
constexpr int32 Frames = 90;
constexpr int32 UnitsPerFrame = 800;
constexpr int32 EndTick = Frames * UnitsPerFrame;
constexpr auto MapPath = TEXT("/Game/Yed1z/Maps/Harbor");
constexpr auto SequencePath = TEXT("/Game/Yed1z/Sequences/Harbor");
constexpr auto BlueprintPath = TEXT("/Game/Yed1z/Blueprints/BP_Harbor");
constexpr auto PresetPath = TEXT("/Game/Yed1z/Sequences/Output");

static bool RegisterAsset(UObject* Object, TArray<UPackage*>& Packages)
{
    if (!IsValid(Object) || !Object->IsAsset()) return false;
    FAssetRegistryModule::AssetCreated(Object);
    Object->MarkPackageDirty();
    Packages.AddUnique(Object->GetOutermost());
    return true;
}

static UBlueprint* HarborMode()
{
    // A project plugin must not take a build dependency on the game module.
    UClass* Parent = LoadClass<AGameModeBase>(nullptr, TEXT("/Script/Yed1zHarbor.Yed1zHarborMode"));
    if (!Parent || !Parent->IsChildOf(AGameModeBase::StaticClass())) return nullptr;
    UPackage* Package = CreatePackage(BlueprintPath);
    if (!Package) return nullptr;
    UBlueprint* BP = FKismetEditorUtilities::CreateBlueprint(
        Parent, Package, TEXT("BP_Harbor"), BPTYPE_Normal, FName(TEXT("Yed1zStudio")));
    if (!BP) return nullptr;
    FKismetEditorUtilities::CompileBlueprint(BP);
    if (BP->Status == BS_Error || !BP->GeneratedClass || !BP->GeneratedClass->IsChildOf(Parent)) return nullptr;
    return BP;
}

static UMoviePipelinePrimaryConfig* ReviewPreset()
{
    UPackage* Package = CreatePackage(PresetPath);
    if (!Package) return nullptr;
    auto* Preset = NewObject<UMoviePipelinePrimaryConfig>(Package, TEXT("Output"), RF_Public | RF_Standalone | RF_Transactional);
    if (!Preset) return nullptr;
    auto* Output = Cast<UMoviePipelineOutputSetting>(Preset->FindOrAddSettingByClass(
        UMoviePipelineOutputSetting::StaticClass(), false, true));
    if (!Output || !Preset->FindOrAddSettingByClass(UMoviePipelineDeferredPassBase::StaticClass(), false, true) ||
        !Preset->FindOrAddSettingByClass(UMoviePipelineImageSequenceOutput_PNG::StaticClass(), false, true)) return nullptr;
    Output->OutputDirectory.Path = TEXT("{project_dir}/Saved/Yed1z/Frames");
    Output->FileNameFormat = TEXT("Harbor_{frame_number}");
    Output->ZeroPadFrameNumbers = 4;
    Output->FrameNumberOffset = 0;
    Output->bOverrideExistingOutput = false;
    Output->OutputResolution = FIntPoint(1280, 720);
    Output->bUseCustomFrameRate = false;
    Output->bUseCustomPlaybackRange = false;
    return Preset;
}

static ULevelSequence* CameraMove(UWorld* World, ACameraActor* Camera, const FVector& Start, const FVector& Target)
{
    UPackage* Package = CreatePackage(SequencePath);
    if (!Package) return nullptr;
    auto* Sequence = NewObject<ULevelSequence>(Package, TEXT("Harbor"), RF_Public | RF_Standalone | RF_Transactional);
    if (!Sequence) return nullptr;
    Sequence->Initialize();
    UMovieScene* Scene = Sequence->GetMovieScene();
    if (!Scene) return nullptr;
    Scene->SetTickResolutionDirectly(FFrameRate(FrameRate * UnitsPerFrame, 1));
    Scene->SetDisplayRate(FFrameRate(FrameRate, 1));
    Scene->SetPlaybackRange(FFrameNumber(0), EndTick, false);
    const FGuid Guid = Scene->AddPossessable(TEXT("Harbor Camera"), Camera->GetClass());
    if (!Guid.IsValid()) return nullptr;
    Sequence->BindPossessableObject(Guid, *Camera, World);

    auto* Track = Scene->AddTrack<UMovieScene3DTransformTrack>(Guid);
    auto* Transform = Track ? Cast<UMovieScene3DTransformSection>(Track->CreateNewSection()) : nullptr;
    if (!Transform) return nullptr;
    const TRange<FFrameNumber> Range(FFrameNumber(0), FFrameNumber(EndTick));
    Transform->SetRange(Range);
    Track->AddSection(*Transform);
    const FVector End(-708, -656, 498);
    const FRotator RotationA = (Target - Start).Rotation();
    const FRotator RotationB = (Target - End).Rotation();
    const double A[] = { Start.X, Start.Y, Start.Z, RotationA.Roll, RotationA.Pitch, RotationA.Yaw, 1, 1, 1 };
    const double B[] = { End.X, End.Y, End.Z, RotationB.Roll, RotationB.Pitch, RotationB.Yaw, 1, 1, 1 };
    for (int32 Index = 0; Index < 9; ++Index)
    {
        auto* Channel = Transform->GetChannelProxy().GetChannel<FMovieSceneDoubleChannel>(Index);
        if (!Channel) return nullptr;
        Channel->AddLinearKey(FFrameNumber(0), A[Index]);
        Channel->AddLinearKey(FFrameNumber((Frames - 1) * UnitsPerFrame), B[Index]);
    }
    auto* Cuts = Cast<UMovieSceneCameraCutTrack>(Scene->AddCameraCutTrack(UMovieSceneCameraCutTrack::StaticClass()));
    if (!Cuts) return nullptr;
    const FMovieSceneObjectBindingID Binding{UE::MovieScene::FRelativeObjectBindingID(Guid)};
    UMovieSceneCameraCutSection* Shot = Cuts->AddNewCameraCut(Binding, FFrameNumber(0));
    if (!Shot) return nullptr;
    Shot->SetRange(Range);
    if (Cuts->GetAllSections().Num() != 1 || Shot->GetCameraBindingID().GetGuid() != Guid ||
        Scene->GetPlaybackRange() != Range || Scene->GetDisplayRate() != FFrameRate(FrameRate, 1)) return nullptr;
    return Sequence;
}

static bool CreateReview(UWorld* World, TArray<UPackage*>& Packages)
{
    UBlueprint* BP = HarborMode();
    if (!RegisterAsset(BP, Packages) || !RegisterAsset(BuildHarborMaterial(), Packages) ||
        !RegisterAsset(ReviewPreset(), Packages) || !World->GetWorldSettings()) return false;
    World->GetWorldSettings()->DefaultGameMode = BP->GeneratedClass;

    const FVector Start(-810, -740, 545);
    const FVector Target(-100, 100, 75);
    auto* Player = World->SpawnActor<APlayerStart>(FVector(-320, 0, 100), FRotator::ZeroRotator);
    auto* Camera = World->SpawnActor<ACameraActor>(Start, (Target - Start).Rotation());
    if (!Player || !Camera || !Camera->GetCameraComponent()) return false;
    Camera->SetActorLabel(TEXT("Harbor Camera"));
    Camera->GetCameraComponent()->SetFieldOfView(53.0f);
    Camera->GetCameraComponent()->SetAspectRatio(16.f / 9.f);
    // Persist the actor path before binding Sequencer to the level camera.
    if (!UEditorLoadingAndSavingUtils::SaveMap(World, MapPath)) return false;
    return RegisterAsset(CameraMove(World, Camera, Start, Target), Packages);
}
}
`;
