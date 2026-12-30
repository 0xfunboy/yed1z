export const modeHeader=String.raw`#pragma once
#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/HUD.h"
#include "GameFramework/SaveGame.h"
#include "HarborRules.h"
#include "Yed1zHarborMode.generated.h"

class AHarborKeeper;
class AHarborDock;
class UAnimSequence;
class UMaterialInterface;
class UNiagaraSystem;
class USkeletalMesh;
class UStaticMesh;

USTRUCT()
struct FHarborArt
{
    GENERATED_BODY()
    UPROPERTY() TObjectPtr<USkeletalMesh> Keeper;
    UPROPERTY() TObjectPtr<UAnimSequence> Idle;
    UPROPERTY() TObjectPtr<UAnimSequence> Walk;
    UPROPERTY() TObjectPtr<UAnimSequence> Turn;
    UPROPERTY() TObjectPtr<UAnimSequence> Reach;
    UPROPERTY() TObjectPtr<UMaterialInterface> Paint;
    UPROPERTY() TArray<TObjectPtr<UStaticMesh>> Prop;
    void Read();
    bool Ready() const;
};

UCLASS()
class YED1ZHARBOR_API UHarborSave : public USaveGame
{
    GENERATED_BODY()
public:
    UPROPERTY(SaveGame) int32 Format=1;
    UPROPERTY(SaveGame) int32 Stage=0;
};

UCLASS(Blueprintable)
class YED1ZHARBOR_API AYed1zHarborMode : public AGameModeBase
{
    GENERATED_BODY()
public:
    AYed1zHarborMode();
    virtual void BeginPlay() override;
    virtual void Tick(float DeltaSeconds) override;
    virtual AActor* ChoosePlayerStart_Implementation(AController* Player) override;

    UFUNCTION(BlueprintPure, Category="Harbor") int32 QuestStage() const { return State.Stage; }
    UFUNCTION(BlueprintPure, Category="Harbor") bool CarryingPack() const { return State.HasPack(); }
    UFUNCTION(BlueprintCallable, Category="Harbor") void ResetDelivery();
    UFUNCTION(BlueprintCallable, Category="Harbor") void ToggleDetail();
    UFUNCTION(BlueprintImplementableEvent, Category="Harbor") void OnDeliveryChanged(int32 NewStage, bool bHasPack);
    UFUNCTION(BlueprintImplementableEvent, Category="Harbor") void OnHarborReady(bool bImportedArtReady);
    UPROPERTY(EditDefaultsOnly,BlueprintReadOnly,Category="Harbor") TObjectPtr<UNiagaraSystem> DeliveryEffect;
    UPROPERTY(EditDefaultsOnly,BlueprintReadOnly,Category="Harbor") bool bDetailed=true;

    bool Interact(AHarborKeeper* Person);
    Harbor::Quest State;
    UPROPERTY() FHarborArt Art;
    bool bTest=false;
    bool bSaveIssue=false;
private:
    UPROPERTY() TObjectPtr<AHarborDock> Dock;
    Harbor::Route Route;
    double Elapsed=0;
    bool bHasDriven=false;
    bool bVerifiedPack=false;
    bool bExiting=false;
    void Save();
    void FinishTest(bool bOkay);
};

UCLASS()
class YED1ZHARBOR_API AHarborHUD : public AHUD
{
    GENERATED_BODY()
public:
    virtual void DrawHUD() override;
};
`;

export const modeSource=String.raw`#include "Yed1zHarborMode.h"
#include "HarborKeeper.h"
#include "HarborDock.h"
#include "Animation/AnimSequence.h"
#include "AssetRegistry/AssetRegistryModule.h"
#include "AssetRegistry/IAssetRegistry.h"
#include "Engine/Canvas.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerStart.h"
#include "HAL/PlatformMisc.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInterface.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Modules/ModuleManager.h"
#include "NiagaraFunctionLibrary.h"
#include "NiagaraSystem.h"

namespace
{
const FString HarborSlot(TEXT("Yed1zHarbor_v1"));
Harbor::XY Footprint(const AActor& Actor)
{
    const FVector P=Actor.GetActorLocation();
    return {P.X,P.Y};
}
}

void FHarborArt::Read()
{
    auto& Registry=FModuleManager::LoadModuleChecked<FAssetRegistryModule>(TEXT("AssetRegistry")).Get();
    const FName HeroPath(TEXT("/Game/Yed1z/Generated/Character"));
    const FName PropPath(TEXT("/Game/Yed1z/Generated/Prop"));
    TArray<FAssetData> Items,Parts;
    Registry.GetAssetsByPath(HeroPath,Items,true,false);
    Registry.GetAssetsByPath(PropPath,Parts,true,false);
    Items.Append(Parts);
    Items.Sort([](const FAssetData& L,const FAssetData& R){ return L.PackageName.LexicalLess(R.PackageName); });
    for (const FAssetData& Data:Items)
    {
        const auto ClassPath=Data.AssetClassPath;
        if (ClassPath==USkeletalMesh::StaticClass()->GetClassPathName() && !Keeper)
            Keeper=Cast<USkeletalMesh>(Data.GetAsset());
        if (ClassPath==UStaticMesh::StaticClass()->GetClassPathName() &&
            Data.PackagePath.ToString().StartsWith(PropPath.ToString()) && Prop.Num()<96)
        {
            if (UStaticMesh* Part=Cast<UStaticMesh>(Data.GetAsset())) Prop.Add(Part);
        }
    }
    for (const FAssetData& Data:Items)
    {
        if (!Keeper || Data.AssetClassPath!=UAnimSequence::StaticClass()->GetClassPathName()) continue;
        UAnimSequence* Clip=Cast<UAnimSequence>(Data.GetAsset());
        if (!Clip || Clip->GetSkeleton()!=Keeper->GetSkeleton() || Clip->GetPlayLength()<=0) continue;
        const FString Key=Data.AssetName.ToString();
        if (Key.Contains(TEXT("Idle"))) Idle=Clip;
        else if (Key.Contains(TEXT("Walk"))) Walk=Clip;
        else if (Key.Contains(TEXT("Turn"))) Turn=Clip;
        else if (Key.Contains(TEXT("Reach"))) Reach=Clip;
    }
    Paint=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Yed1z/Generated/M_Harbor.M_Harbor"),nullptr,LOAD_NoWarn);
}

bool FHarborArt::Ready() const
{
    return Keeper && Keeper->GetRefSkeleton().FindBoneIndex(TEXT("Chest"))!=INDEX_NONE &&
        Keeper->GetRefSkeleton().GetNum()>=21 && Idle && Walk && Turn && Reach && !Prop.IsEmpty() && Paint;
}

AYed1zHarborMode::AYed1zHarborMode()
{
    PrimaryActorTick.bCanEverTick=true;
    DefaultPawnClass=AHarborKeeper::StaticClass();
    HUDClass=AHarborHUD::StaticClass();
}

AActor* AYed1zHarborMode::ChoosePlayerStart_Implementation(AController* Player)
{
    if (AActor* Existing=Super::ChoosePlayerStart_Implementation(Player)) return Existing;
    return GetWorld()->SpawnActor<APlayerStart>(FVector(Harbor::Start.X,Harbor::Start.Y,100),FRotator::ZeroRotator);
}

void AYed1zHarborMode::BeginPlay()
{
    Super::BeginPlay();
#if !UE_BUILD_SHIPPING
    bTest=FParse::Param(FCommandLine::Get(),TEXT("Yed1zPlaytest"));
#endif
    Art.Read();
    if (!bTest && UGameplayStatics::DoesSaveGameExist(HarborSlot,0))
    {
        UHarborSave* Prev=Cast<UHarborSave>(UGameplayStatics::LoadGameFromSlot(HarborSlot,0));
        bSaveIssue=!Prev || !State.Restore(Prev->Format,Prev->Stage);
    }
    Dock=GetWorld()->SpawnActor<AHarborDock>();
    if (Dock) Dock->Build(Art,bDetailed);
    if (Art.Ready() && Dock)
    {
        UE_LOG(LogTemp,Display,TEXT("YED1Z_HARBOR_READY"));
    }
    else
    {
        UE_LOG(LogTemp,Warning,TEXT("Harbor imports incomplete. Run the Yed1zStudio import commandlet for this project."));
    }
    OnHarborReady(Art.Ready() && Dock!=nullptr);
}

void AYed1zHarborMode::Save()
{
    if (bTest || bSaveIssue) return;
    UHarborSave* Slot=NewObject<UHarborSave>();
    Slot->Stage=State.Stage;
    bSaveIssue=!UGameplayStatics::SaveGameToSlot(Slot,HarborSlot,0);
}

void AYed1zHarborMode::ResetDelivery()
{
    if (bTest) return;
    State.Restore(1,0);
    if (AHarborKeeper* Person=Cast<AHarborKeeper>(UGameplayStatics::GetPlayerPawn(this,0)))
    {
        Person->GetCharacterMovement()->StopMovementImmediately();
        Person->SetActorLocationAndRotation(FVector(Harbor::Start.X,Harbor::Start.Y,100), FRotator::ZeroRotator);
    }
    OnDeliveryChanged(0,false);
    Save();
}

void AYed1zHarborMode::ToggleDetail()
{
    bDetailed=!bDetailed;
    if (Dock) Dock->Detail(bDetailed);
}

bool AYed1zHarborMode::Interact(AHarborKeeper* Person)
{
    if (!Person || !Dock || Person!=UGameplayStatics::GetPlayerPawn(this,0) || Person->GetCharacterMovement()->IsFalling()) return false;
    const auto P=Footprint(*Person);
    if (!State.Begin(P)) return false;
    const auto Facing=P.To(State.Target());
    Person->GetCharacterMovement()->StopMovementImmediately();
    Person->SetActorRotation(FVector(Facing.X,Facing.Y,0).Rotation());
    return true;
}

void AYed1zHarborMode::FinishTest(bool bOkay)
{
    if (bExiting) return;
    bExiting=true;
    if (bOkay) { UE_LOG(LogTemp,Display,TEXT("YED1Z_HARBOR_PLAYTEST_OK")); }
    else { UE_LOG(LogTemp,Error,TEXT("YED1Z_HARBOR_PLAYTEST_FAILED")); }
    FPlatformMisc::RequestExitWithStatus(false,bOkay?0:1,TEXT("Yed1zHarbor.Automation"));
}

void AYed1zHarborMode::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    Elapsed+=DeltaSeconds;
    auto* Person=Cast<AHarborKeeper>(UGameplayStatics::GetPlayerPawn(this,0));
    if (bTest && (Elapsed>40 || !Dock || !Art.Ready())) { FinishTest(false); return; }
    if (!Person || !Dock || bExiting) return;
    Person->Configure(Art);
    const Harbor::XY P=Footprint(*Person);
    if (bTest && Elapsed>.5)
    {
        bool bUse=false;
        const auto AutoMove=Route.Next(P,State,bUse);
        if (AutoMove.Length()>.1) bHasDriven=true;
        Person->Drive(AutoMove);
        if (bUse) Person->Use();
    }
    if (State.Advance(DeltaSeconds,P))
    {
        OnDeliveryChanged(State.Stage,State.HasPack());
        Save();
        if (DeliveryEffect && bDetailed && !bTest)
            UNiagaraFunctionLibrary::SpawnSystemAtLocation(this,DeliveryEffect,Person->GetActorLocation());
    }
    Dock->Update(State,Elapsed);
    Person->Present(State);
    if (bTest && State.HasPack() && Person->WearingPack()) bVerifiedPack=true;
    if (bTest && State.Finished() && !State.Busy())
        FinishTest(bHasDriven && bVerifiedPack && !Person->WearingPack() && Dock->IsOpen() && State.Transitions==2);
}

void AHarborHUD::DrawHUD()
{
    Super::DrawHUD();
    const auto* Mode=GetWorld()->GetAuthGameMode<AYed1zHarborMode>();
    const APawn* Person=UGameplayStatics::GetPlayerPawn(this,0);
    if (!Canvas || !Mode || !Person) return;
    const auto& Quest=Mode->State;
    const float S=FMath::Clamp(float(Canvas->SizeX)/1000.f,.65f,1.8f);
    const FLinearColor Ink(.014f,.043f,.062f,.91f),Mint(.32f,.92f,.77f),Gold(1.f,.7f,.23f);
    const FString Goal=Quest.Finished()?TEXT("02 / 02   |   Gauge online")
        : Quest.HasPack()?TEXT("01 / 02   |   Carry the pack to the gauge"):TEXT("00 / 02   |   Collect the signal pack");
    DrawRect(Ink,20*S,20*S,335*S,96*S);
    DrawRect(Gold,20*S,20*S,4*S,96*S);
    DrawText(TEXT("L A N T E R N    Q U A Y"),Gold,38*S,32*S,nullptr,1.15f*S);
    DrawText(Goal,FLinearColor::White,38*S,56*S,nullptr,1.15f*S);
    DrawText(Quest.HasPack()?TEXT("Cargo   1 / 1"):TEXT("Cargo   0 / 1"),Mint,38*S,83*S,nullptr,S);
    const bool bNear=Quest.Near(Footprint(*Person));
    DrawRect(Ink,20*S,Canvas->SizeY-61*S,475*S,40*S);
    const FString Help=Quest.Finished()?TEXT("Delivery complete     /     R   restart"):
        bNear?TEXT("E   interact     /     Follow the guide light"):TEXT("WASD   move     E   use     Q   detail     R   restart");
    DrawText(Help,Mint,35*S,Canvas->SizeY-48*S,nullptr,1.1f*S);
    if (!Mode->Art.Ready() || Mode->bSaveIssue)
        DrawText(Mode->bSaveIssue?TEXT("Session only. Check save data."):TEXT("Fallback art. Run the Studio import."),
            Gold,30*S,127*S,nullptr,1.1f*S);
}
`;
