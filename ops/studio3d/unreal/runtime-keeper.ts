export const keeperHeader=String.raw`#pragma once
#include "CoreMinimal.h"
#include "Abilities/GameplayAbility.h"
#include "AbilitySystemInterface.h"
#include "GameFramework/Character.h"
#include "HarborRules.h"
#include "HarborKeeper.generated.h"

class UCameraComponent;
class USpringArmComponent;
class UAbilitySystemComponent;
class UAnimSequence;
struct FHarborArt;

UCLASS()
class YED1ZHARBOR_API UHarborUseAbility : public UGameplayAbility
{
    GENERATED_BODY()
public:
    UHarborUseAbility();
    virtual void ActivateAbility(const FGameplayAbilitySpecHandle Handle,
        const FGameplayAbilityActorInfo* ActorInfo, const FGameplayAbilityActivationInfo ActivationInfo,
        const FGameplayEventData* TriggerEventData) override;
};

UCLASS(Blueprintable)
class YED1ZHARBOR_API AHarborKeeper : public ACharacter, public IAbilitySystemInterface
{
    GENERATED_BODY()
public:
    AHarborKeeper();
    virtual void BeginPlay() override;
    virtual void Tick(float DeltaSeconds) override;
    virtual UAbilitySystemComponent* GetAbilitySystemComponent() const override;
    UFUNCTION(BlueprintCallable,Category="Harbor") void Use();
    UFUNCTION(BlueprintPure,Category="Harbor") bool WearingPack() const;
    UPROPERTY(EditDefaultsOnly,BlueprintReadOnly,Category="Harbor") float MeshYaw=0.f;
    void Configure(const FHarborArt& Art);
    void Present(const Harbor::Quest& Quest);
    void Drive(Harbor::XY Input);
private:
    UPROPERTY(VisibleAnywhere,Category="Harbor") TObjectPtr<USpringArmComponent> Boom;
    UPROPERTY(VisibleAnywhere,Category="Harbor") TObjectPtr<UCameraComponent> Lens;
    UPROPERTY(VisibleAnywhere,Category="Harbor") TObjectPtr<UAbilitySystemComponent> Abilities;
    UPROPERTY() TObjectPtr<USceneComponent> Pack;
    UPROPERTY() TObjectPtr<UAnimSequence> Current;
    bool bConfigured=false;
};
`;
export const keeperSource=String.raw`#include "HarborKeeper.h"
#include "Yed1zHarborMode.h"
#include "HarborPaint.h"
#include "AbilitySystemComponent.h"
#include "Animation/AnimSequence.h"
#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "InputCoreTypes.h"

UHarborUseAbility::UHarborUseAbility()
{
    InstancingPolicy=EGameplayAbilityInstancingPolicy::InstancedPerActor;
    NetExecutionPolicy=EGameplayAbilityNetExecutionPolicy::LocalOnly;
}
void UHarborUseAbility::ActivateAbility(const FGameplayAbilitySpecHandle Handle,
    const FGameplayAbilityActorInfo* ActorInfo,const FGameplayAbilityActivationInfo ActivationInfo,
    const FGameplayEventData* TriggerEventData)
{
    (void)TriggerEventData;
    AHarborKeeper* Person=Cast<AHarborKeeper>(ActorInfo->AvatarActor.Get());
    auto* Mode=Person?Person->GetWorld()->GetAuthGameMode<AYed1zHarborMode>():nullptr;
    const bool bStarted=Mode && CommitAbility(Handle,ActorInfo,ActivationInfo) && Mode->Interact(Person);
    EndAbility(Handle,ActorInfo,ActivationInfo,false,!bStarted);
}
AHarborKeeper::AHarborKeeper()
{
    PrimaryActorTick.bCanEverTick=true;
    bUseControllerRotationYaw=false;
    GetCapsuleComponent()->InitCapsuleSize(Harbor::BodyRadius,94.f);
    GetMesh()->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    auto* Movement=GetCharacterMovement();
    Movement->bOrientRotationToMovement=true;
    Movement->RotationRate=FRotator(0,720,0);
    Movement->MaxWalkSpeed=150;
    Movement->MaxStepHeight=20;
    Movement->BrakingDecelerationWalking=3600;
    Boom=CreateDefaultSubobject<USpringArmComponent>(TEXT("Orbit"));
    Boom->SetupAttachment(GetRootComponent());
    Boom->SetAbsolute(false,true,false);
    Boom->SetRelativeRotation(FRotator(-43,0,0));
    Boom->TargetArmLength=735;
    Boom->bDoCollisionTest=false;
    Boom->bEnableCameraLag=true;
    Boom->CameraLagSpeed=8;
    Lens=CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
    Lens->SetupAttachment(Boom,USpringArmComponent::SocketName);
    Lens->SetFieldOfView(67);
    Abilities=CreateDefaultSubobject<UAbilitySystemComponent>(TEXT("Abilities"));
}
UAbilitySystemComponent* AHarborKeeper::GetAbilitySystemComponent() const { return Abilities.Get(); }
void AHarborKeeper::BeginPlay()
{
    Super::BeginPlay();
    Abilities->InitAbilityActorInfo(this,this);
    if (HasAuthority()) Abilities->GiveAbility(FGameplayAbilitySpec(UHarborUseAbility::StaticClass(),1));
}
void AHarborKeeper::Configure(const FHarborArt& Art)
{
    if (bConfigured) return;
    bConfigured=true;
    const bool bRig=Art.Keeper && Art.Keeper->GetRefSkeleton().FindBoneIndex(TEXT("Chest"))!=INDEX_NONE;
    if (bRig)
    {
        GetMesh()->SetSkeletalMesh(Art.Keeper.Get());
        GetMesh()->SetRelativeLocation(FVector(0,0,-94));
        GetMesh()->SetRelativeRotation(FRotator(0,MeshYaw,0));
        GetMesh()->VisibilityBasedAnimTickOption=EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
    }
    else
    {
        FHarborPaint Proxy;
        Proxy.Box({0,0,14},{38,48,70},FColor(23,136,140));
        Proxy.Box({0,0,66},{32,32,31},FColor(194,126,69));
        Proxy.Box({0,0,83},{35,38,12},FColor(255,169,50));
        for (int Sign : {-1,1}) Proxy.Box(FVector(0,10*Sign,-55),{19,17,78},FColor(25,62,81));
        Proxy.Attach(this,GetRootComponent(),Art.Paint.Get());
    }
    FHarborPaint Bag;
    Bag.Box({-22,0,-4},{18,34,40},FColor(194,77,39));
    Bag.Box({-32,0,-8},{5,28,21},FColor(239,159,62));
    Bag.Box({-35,0,-3},{3,8,7},FColor(255,218,122));
    Pack=Bag.Attach(this,bRig?static_cast<USceneComponent*>(GetMesh()):GetRootComponent(),Art.Paint.Get(),
        bRig?FName(TEXT("Chest")):NAME_None);
    if (!bRig) Pack->SetRelativeLocation(FVector(0,0,31));
    Pack->SetVisibility(false,true);
}
bool AHarborKeeper::WearingPack() const { return Pack && Pack->IsVisible(); }
void AHarborKeeper::Present(const Harbor::Quest& Quest)
{
    if (Pack) Pack->SetVisibility(Quest.HasPack(),true);
    if (!GetMesh()->GetSkeletalMeshAsset()) return;
    auto* Mode=GetWorld()->GetAuthGameMode<AYed1zHarborMode>();
    if (!Mode) return;
    const auto& Art=Mode->Art;
    UAnimSequence* Desired=Quest.Busy()?Art.Reach.Get():(GetVelocity().Size2D()>12?Art.Walk.Get():Art.Idle.Get());
    if (Desired && Desired!=Current)
    {
        Current=Desired;
        GetMesh()->PlayAnimation(Desired,!Quest.Busy());
    }
}
void AHarborKeeper::Drive(Harbor::XY Input)
{
    AddMovementInput(FVector::ForwardVector,float(Input.X));
    AddMovementInput(FVector::RightVector,float(Input.Y));
}
void AHarborKeeper::Use()
{
    Abilities->TryActivateAbilityByClass(UHarborUseAbility::StaticClass(),false);
}
void AHarborKeeper::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    APlayerController* PC=Cast<APlayerController>(GetController());
    auto* Mode=GetWorld()->GetAuthGameMode<AYed1zHarborMode>();
    if (!PC || !Mode || Mode->bTest) return;
    const auto Held=[PC](FKey A,FKey B){ return PC->IsInputKeyDown(A)||PC->IsInputKeyDown(B)?1.0:0.0; };
    if (!Mode->State.Busy())
    {
        Drive(Harbor::Controls(Held(EKeys::W,EKeys::Up)-Held(EKeys::S,EKeys::Down)+PC->GetInputAnalogKeyState(EKeys::Gamepad_LeftY),
            Held(EKeys::D,EKeys::Right)-Held(EKeys::A,EKeys::Left)+PC->GetInputAnalogKeyState(EKeys::Gamepad_LeftX)));
        if (PC->WasInputKeyJustPressed(EKeys::E) || PC->WasInputKeyJustPressed(EKeys::Gamepad_FaceButton_Bottom)) Use();
    }
    if (PC->WasInputKeyJustPressed(EKeys::Q)) Mode->ToggleDetail();
    if (PC->WasInputKeyJustPressed(EKeys::R)) Mode->ResetDelivery();
    const float Wheel=PC->GetInputAnalogKeyState(EKeys::MouseWheelAxis);
    Boom->TargetArmLength=FMath::Clamp(Boom->TargetArmLength-Wheel*40.f,510.f,1040.f);
}
`;
