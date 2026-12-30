// The operator has already reconstructed the source project from its authenticated revision.
// Repeat the file boundary and model invariants inside Unreal before invoking Interchange.
export const glbSource=String.raw`
#include "Animation/AnimSequence.h"
#include "Animation/Skeleton.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Engine/Texture.h"
#include "InterchangeGenericAnimationPipeline.h"
#include "InterchangeGenericAssetsPipeline.h"
#include "InterchangeGenericAssetsPipelineSharedSettings.h"
#include "InterchangeGenericMeshPipeline.h"
#include "InterchangeManager.h"
#include "InterchangeSourceData.h"
#include "InterchangeglTFPipeline.h"
#include "Materials/MaterialInterface.h"
#include "Misc/SecureHash.h"
#include "UObject/StrongObjectPtrTemplates.h"

namespace Yed1zEditor
{
struct FSourceArt
{
    FString Filename;
    FString Fingerprint;
    TArray<FString> Clips;
    int64 Bytes = 0;
    bool bTextures = false;
};

struct FInspection
{
    int32 StaticMeshes = 0;
    int32 SkeletalMeshes = 0;
    int32 Materials = 0;
    int32 Textures = 0;
    int32 Bones = 0;
    TArray<FString> Animations;
    TArray<UPackage*> Packages;
};

static bool EmbeddedOnly(const TSharedPtr<FJsonValue>& Value, int32 Depth)
{
    if (!Value.IsValid() || Depth > 32) return false;
    if (Value->Type == EJson::Object)
    {
        for (const auto& Entry : Value->AsObject()->Values)
        {
            if (Entry.Key.Equals(TEXT("uri"), ESearchCase::IgnoreCase) ||
                Entry.Key.Equals(TEXT("extensions"), ESearchCase::IgnoreCase) ||
                !EmbeddedOnly(Entry.Value, Depth + 1)) return false;
        }
    }
    else if (Value->Type == EJson::Array)
    {
        for (const auto& Child : Value->AsArray()) if (!EmbeddedOnly(Child, Depth + 1)) return false;
    }
    return true;
}

static uint32 ReadLE(const uint8* P)
{
    return uint32(P[0]) | (uint32(P[1]) << 8) | (uint32(P[2]) << 16) | (uint32(P[3]) << 24);
}

static bool InspectSource(bool bCharacter, FSourceArt& Art)
{
    IFileManager& Files = IFileManager::Get();
    const FString Root = FPaths::ConvertRelativePathToFull(FPaths::ProjectDir());
    const FString Folder = FPaths::Combine(Root, TEXT("SourceArt"));
    Art.Filename = FPaths::Combine(Folder, bCharacter ? TEXT("character.glb") : TEXT("asset.glb"));
    Art.Bytes = Files.FileSize(*Art.Filename);
    if (Files.IsSymlink(*Folder) || Files.IsSymlink(*Art.Filename) ||
        Art.Bytes < 32 || Art.Bytes > 8 * 1024 * 1024) return false;
    TArray<uint8> Bytes;
    if (!FFileHelper::LoadFileToArray(Bytes, *Art.Filename) || Bytes.Num() != Art.Bytes) return false;
    const uint8* P = Bytes.GetData();
    const uint32 JsonSize = ReadLE(P + 12);
    if (ReadLE(P) != 0x46546c67u || ReadLE(P + 4) != 2 || ReadLE(P + 8) != uint32(Bytes.Num()) ||
        !JsonSize || JsonSize % 4 || JsonSize > uint32(Bytes.Num() - 28) || ReadLE(P + 16) != 0x4e4f534au ||
        ReadLE(P + 20 + JsonSize) != uint32(Bytes.Num() - 28) - JsonSize ||
        ReadLE(P + 24 + JsonSize) != 0x004e4942u) return false;
    const FUTF8ToTCHAR Converted(reinterpret_cast<const ANSICHAR*>(P + 20), int32(JsonSize));
    const FString JsonText(Converted.Length(), Converted.Get());
    TSharedPtr<FJsonObject> Document;
    const auto Reader = TJsonReaderFactory<>::Create(JsonText);
    if (!FJsonSerializer::Deserialize(Reader, Document) || !Document.IsValid() ||
        !EmbeddedOnly(MakeShared<FJsonValueObject>(Document), 0)) return false;
    const TSharedPtr<FJsonObject>* Metadata = nullptr;
    FString Generator, Version;
    if (!Document->TryGetObjectField(TEXT("asset"), Metadata) ||
        !(*Metadata)->TryGetStringField(TEXT("generator"), Generator) || Generator != TEXT("YED1Z Studio 3D") ||
        !(*Metadata)->TryGetStringField(TEXT("version"), Version) || Version != TEXT("2.0")) return false;
    const TArray<TSharedPtr<FJsonValue>>* Items = nullptr;
    if (!Document->TryGetArrayField(TEXT("buffers"), Items) || Items->Num() != 1 ||
        !Document->TryGetArrayField(TEXT("meshes"), Items) || Items->IsEmpty() ||
        !Document->TryGetArrayField(TEXT("materials"), Items) || Items->IsEmpty()) return false;
    for (const auto& Item : *Items)
    {
        if (Item->Type != EJson::Object ||
            !Item->AsObject()->HasTypedField<EJson::Object>(TEXT("pbrMetallicRoughness"))) return false;
    }
    Art.bTextures = Document->TryGetArrayField(TEXT("images"), Items) && !Items->IsEmpty();
    if (Art.bTextures)
    {
        for (const auto& Item : *Items)
        {
            FString Type;
            if (Item->Type != EJson::Object ||
                !Item->AsObject()->TryGetStringField(TEXT("mimeType"), Type) || Type != TEXT("image/png") ||
                !Item->AsObject()->HasTypedField<EJson::Number>(TEXT("bufferView"))) return false;
        }
    }
    if (bCharacter)
    {
        if (!Document->TryGetArrayField(TEXT("skins"), Items) || Items->Num() != 1 ||
            !Document->TryGetArrayField(TEXT("animations"), Items) || Items->Num() < 4) return false;
        const TCHAR* Core[] = { TEXT("Idle"), TEXT("Walk"), TEXT("Turn"), TEXT("Reach") };
        for (int32 Index = 0; Index < Items->Num(); ++Index)
        {
            const auto& Item = (*Items)[Index];
            FString Name;
            const FString Expected = Index < 4 ? FString(Core[Index]) : FString::Printf(TEXT("Retarget%d"), Index - 3);
            if (Item->Type != EJson::Object || !Item->AsObject()->TryGetStringField(TEXT("name"), Name) ||
                !Name.Equals(Expected, ESearchCase::CaseSensitive)) return false;
            Art.Clips.Add(Name);
        }
    }
    else if (Document->HasField(TEXT("skins")) || Document->HasField(TEXT("animations"))) return false;
    Art.Fingerprint = FSHA1::HashBuffer(P, uint64(Bytes.Num())).ToString().ToLower();
    return true;
}

static bool ImportArt(const FSourceArt& Art, bool bCharacter, FInspection& Out)
{
    const FString Destination = bCharacter ? TEXT("/Game/Yed1z/Generated/Character") : TEXT("/Game/Yed1z/Generated/Prop");
    TStrongObjectPtr<UInterchangeSourceData> Data(UInterchangeManager::CreateSourceData(Art.Filename));
    TStrongObjectPtr<UInterchangeGenericAssetsPipeline> Generic(NewObject<UInterchangeGenericAssetsPipeline>());
    TStrongObjectPtr<UInterchangeGLTFPipeline> Gltf(NewObject<UInterchangeGLTFPipeline>());
    if (!Data.IsValid() || !Generic.IsValid() || !Gltf.IsValid() || !Generic->MeshPipeline ||
        !Generic->CommonMeshesProperties || !Generic->AnimationPipeline) return false;
    Generic->MeshPipeline->bImportStaticMeshes = !bCharacter;
    Generic->MeshPipeline->bImportSkeletalMeshes = bCharacter;
    if (!bCharacter)
    {
        // Source nodes have individual pivots. Keep their authored placement in a single prop.
        Generic->CommonMeshesProperties->bBakeMeshes = true;
        Generic->MeshPipeline->CombineStaticMeshesBehavior = EInterchangeCombineStaticMeshesBehavior::All;
    }
    Generic->AnimationPipeline->bImportAnimations = bCharacter;
    Generic->AnimationPipeline->bImportBoneTracks = bCharacter;
    FImportAssetParameters Options;
    Options.bIsAutomated = true;
    Options.bReplaceExisting = false;
    Options.bForceShowDialog = false;
    Options.bFollowRedirectors = false;
    Options.OverridePipelines.Emplace(Generic.Get());
    Options.OverridePipelines.Emplace(Gltf.Get());

    auto& Manager = UInterchangeManager::GetInterchangeManager();
    TArray<UObject*> Imported;
    if (!Manager.ImportAsset(Destination, Data.Get(), Options, Imported) || Imported.IsEmpty()) return false;

    const int32 PreviousMaterials = Out.Materials;
    const int32 PreviousTextures = Out.Textures;
    const USkeleton* Skeleton = nullptr;
    TArray<UAnimSequence*> Clips;
    for (UObject* Object : Imported)
    {
        if (!IsValid(Object) || !Object->IsAsset()) return false;
        UPackage* Package = Object->GetOutermost();
        if (!Package || !Package->GetName().StartsWith(Destination + TEXT("/"))) return false;
        Out.Packages.AddUnique(Package);
        if (auto* Mesh = Cast<UStaticMesh>(Object))
        {
            if (bCharacter || Mesh->GetStaticMaterials().IsEmpty()) return false;
            for (const auto& Slot : Mesh->GetStaticMaterials()) if (!Slot.MaterialInterface) return false;
            ++Out.StaticMeshes;
        }
        else if (auto* Body = Cast<USkeletalMesh>(Object))
        {
            if (!bCharacter || Skeleton || !Body->GetSkeleton() || Body->GetMaterials().IsEmpty()) return false;
            for (const auto& Slot : Body->GetMaterials()) if (!Slot.MaterialInterface) return false;
            Skeleton = Body->GetSkeleton();
            Out.Bones = Body->GetRefSkeleton().GetRawBoneNum();
            if (Out.Bones < 21) return false;
            for (const TCHAR* Bone : { TEXT("Hips"), TEXT("Head"), TEXT("RightHand"), TEXT("LeftHand"), TEXT("RightFoot"), TEXT("LeftFoot") })
            {
                if (Body->GetRefSkeleton().FindBoneIndex(FName(Bone)) == INDEX_NONE) return false;
            }
            ++Out.SkeletalMeshes;
        }
        else if (auto* Clip = Cast<UAnimSequence>(Object)) Clips.Add(Clip);
        else if (Object->IsA<UMaterialInterface>()) ++Out.Materials;
        else if (Object->IsA<UTexture>()) ++Out.Textures;
    }
    if (Out.Materials <= PreviousMaterials || (Art.bTextures && Out.Textures <= PreviousTextures)) return false;
    if (!bCharacter) return Out.StaticMeshes == 1 && Clips.IsEmpty();
    if (!Skeleton || Clips.Num() != Art.Clips.Num()) return false;
    for (const FString& Expected : Art.Clips)
    {
        UAnimSequence* Match = nullptr;
        for (auto* Clip : Clips)
        {
            if (Clip->GetName().EndsWith(Expected, ESearchCase::CaseSensitive))
            {
                if (Match) return false;
                Match = Clip;
            }
        }
        if (!Match || Match->GetSkeleton() != Skeleton || !(Match->GetPlayLength() > 0) ||
            !FMath::IsFinite(Match->GetPlayLength())) return false;
        Out.Animations.Add(Match->GetName());
    }
    return true;
}
}
`;
